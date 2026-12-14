import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config, type QueueTargetProvider, type VideoProviderName } from "../config.js";
import {
  claimNextSupabaseJob,
  getVideoProviderSettings,
  listFailedReadyEmailJobs,
  listPendingFailedEmailJobs,
  refundSupabaseJob,
  requeueStaleSupabaseJobs,
  updateSupabaseJob,
  type SantaVideoJobRow,
} from "../jobs/supabaseQueue.js";
import { masterVideo } from "../postprocess/ffmpeg.js";
import { getVideoProvider } from "../providers/index.js";
import { getSantaScene, resolveSceneOutroPath } from "../scenes.js";
import { sendVideoFailedEmail, sendVideoReadyEmail } from "../services/email.js";
import { uploadVideoToR2 } from "../services/r2.js";

/**
 * Scalable retry backoff schedule indexed by completed failed attempt (1-based):
 *   - After attempt 1 fails -> wait 5 minutes
 *   - After attempt 2 fails -> wait 1 hour
 *   - If max_attempts is ever raised beyond 3 -> double each step, capped at 6 hours
 */
const RETRY_BACKOFF_SCHEDULE_MS = [5 * 60_000, 60 * 60_000];
const MAX_RETRY_BACKOFF_MS = 6 * 60 * 60_000;

export function getRetryDelayMs(failedAttempt: number): number {
  const idx = Math.max(0, failedAttempt - 1);
  if (idx < RETRY_BACKOFF_SCHEDULE_MS.length) {
    return RETRY_BACKOFF_SCHEDULE_MS[idx];
  }
  const extraSteps = idx - (RETRY_BACKOFF_SCHEDULE_MS.length - 1);
  const lastBase = RETRY_BACKOFF_SCHEDULE_MS[RETRY_BACKOFF_SCHEDULE_MS.length - 1];
  return Math.min(MAX_RETRY_BACKOFF_MS, lastBase * 2 ** extraSteps);
}

function formatRetryDelay(delayMs: number): string {
  const mins = Math.round(delayMs / 60_000);
  if (mins < 60) {
    return `${mins} ${mins === 1 ? "minute" : "minutes"}`;
  }
  const hours = Math.round((mins / 60) * 10) / 10;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

function slugify(text: string): string {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "kid"
  );
}

function safeRemove(targetPath: string) {
  try {
    fs.rmSync(targetPath, { recursive: true, force: true });
  } catch {
    // ignore cleanup failures
  }
}

/**
 * Retries sending "Video Ready" emails for completed jobs whose initial email
 * failed (e.g. doggy.email rate limit or transient network error).
 */
export async function retryFailedReadyEmails(): Promise<number> {
  if (!config.email.enabled) return 0;

  const jobs = await listFailedReadyEmailJobs(3);
  let sentCount = 0;

  for (const job of jobs) {
    const mail = await sendVideoReadyEmail({
      to: job.notify_email,
      childName: job.child_name,
      jobId: job.id,
    });

    if (mail.sent) {
      sentCount += 1;
      await updateSupabaseJob(job.id, {
        ready_email_status: "sent",
        ready_email_sent_at: new Date().toISOString(),
      });
      console.log(`[worker] retried & sent ready email for job ${job.id} -> ${job.notify_email}`);
    }
  }

  return sentCount;
}

/**
 * Sends or retries "Generation Failed" emails for permanently failed jobs
 * whose notification email hasn't been delivered yet.
 */
export async function retryPendingFailedEmails(): Promise<number> {
  if (!config.email.enabled) return 0;

  const jobs = await listPendingFailedEmailJobs(3);
  let sentCount = 0;

  for (const job of jobs) {
    // Ensure any permanently failed job is refunded before emailing
    if (job.cost_cents > 0 && !job.refunded_at) {
      await refundSupabaseJob(job.id, job.error_message || "Video generation failed");
    }

    const mail = await sendVideoFailedEmail({
      to: job.notify_email,
      childName: job.child_name,
      jobId: job.id,
      refundedCents: job.cost_cents > 0 ? job.cost_cents : undefined,
    });

    if (mail.sent) {
      sentCount += 1;
      await updateSupabaseJob(job.id, {
        failed_email_status: "sent",
        failed_email_sent_at: new Date().toISOString(),
      });
      console.log(`[worker] sent failure email for job ${job.id} -> ${job.notify_email}`);
    } else if (!mail.skipped) {
      await updateSupabaseJob(job.id, {
        failed_email_status: "failed",
      });
    }
  }

  return sentCount;
}

/**
 * Resolves the active cloud provider chain from Supabase `santa_settings`.
 * Order when both are enabled: Replicate (primary — faster & cheaper) -> MiniMax (failover).
 * Returns an empty array when neither cloud provider is enabled (local ComfyUI queue mode).
 */
export async function resolveCloudProviderChain(): Promise<VideoProviderName[]> {
  const settings = await getVideoProviderSettings();
  const chain: VideoProviderName[] = [];

  if (settings.cloudReplicateEnabled) {
    if (config.video.replicate.apiToken) {
      chain.push("replicate");
    } else {
      console.warn(
        "[worker] Replicate is enabled in santa_settings, but REPLICATE_API_TOKEN is missing.",
      );
    }
  }

  if (settings.cloudMinimaxEnabled) {
    if (config.video.minimax.apiKey) {
      chain.push("minimax");
    } else {
      console.warn(
        "[worker] MiniMax is enabled in santa_settings, but MINIMAX_API_KEY is missing.",
      );
    }
  }

  return chain;
}

/**
 * Processes a single claimed `santa_video_jobs` row end-to-end:
 *   1. Generates raw Santa clip via configured provider(s) (with automatic failover if multiple)
 *   2. Masters with ffmpeg (720p upscale + Rudolph outro + Christmas BGM)
 *   3. Uploads final MP4 to Cloudflare R2 (or local /media fallback if R2 not configured)
 *   4. Marks job completed, cleans up temp files, and sends the "Video Ready" email
 */
export async function processSupabaseJob(
  row: SantaVideoJobRow,
  providerChain?: VideoProviderName[],
): Promise<void> {
  const chain: VideoProviderName[] =
    providerChain && providerChain.length > 0 ? providerChain : [config.video.provider];
  const slug = slugify(row.child_name);
  const shortId = row.id.slice(0, 8);
  const workDir = path.join(config.mediaOutDir, "_work", `${slug}_${shortId}`);
  const finalFileName = `santa_for_${slug}_${row.duration_mode}_${shortId}.mp4`;
  const finalPath = path.join(config.mediaOutDir, finalFileName);

  // Periodic heartbeat so crash-recovery never prematurely requeues an active render
  const heartbeatTimer = setInterval(() => {
    void updateSupabaseJob(row.id, { heartbeat_at: new Date().toISOString() });
  }, 30_000);

  try {
    let rawVideoPath: string | null = null;
    let lastError: unknown = null;

    for (let i = 0; i < chain.length; i += 1) {
      const providerName = chain[i];
      const provider = getVideoProvider(providerName);
      const isFallback = i > 0;

      if (isFallback) {
        safeRemove(workDir);
      }

      await updateSupabaseJob(row.id, {
        provider: providerName,
        status: "processing",
        stage: isFallback
          ? `Failing over to ${provider.displayName}...`
          : `Starting ${provider.displayName}...`,
        progress: 10,
        heartbeat_at: new Date().toISOString(),
      });

      try {
        const generated = await provider.generate({
          jobId: row.id,
          childName: row.payload.childName,
          lines: row.payload.lines,
          durationMode: row.payload.durationMode,
          sceneId: row.payload.sceneId,
          workDir,
          onProgress: (stage, progress) => {
            void updateSupabaseJob(row.id, {
              status: "processing",
              stage,
              progress: Math.min(85, Math.max(10, Math.round(progress))),
              heartbeat_at: new Date().toISOString(),
            });
          },
        });
        rawVideoPath = generated.rawVideoPath;
        break;
      } catch (providerErr) {
        lastError = providerErr;
        const errMsg = providerErr instanceof Error ? providerErr.message : String(providerErr);
        const nextProviderName = chain[i + 1];
        if (nextProviderName) {
          const nextProvider = getVideoProvider(nextProviderName);
          console.warn(
            `[worker] job ${row.id} failed on ${providerName} (${errMsg}) — failing over to ${nextProviderName}`,
          );
          await updateSupabaseJob(row.id, {
            status: "processing",
            stage: `${provider.displayName} hit an error — falling back to ${nextProvider.displayName}...`,
            progress: 10,
            heartbeat_at: new Date().toISOString(),
          });
        } else {
          throw providerErr;
        }
      }
    }

    if (!rawVideoPath) {
      throw lastError instanceof Error ? lastError : new Error("Video generation failed");
    }

    const scene = getSantaScene(row.payload.sceneId);
    await updateSupabaseJob(row.id, {
      status: "processing",
      stage: `Post-processing: upscaling, adding ${scene.shortLabel} outro & Christmas BGM...`,
      progress: 88,
      heartbeat_at: new Date().toISOString(),
    });

    await masterVideo(rawVideoPath, finalPath, {
      addOutro: config.postprocess.enableOutro,
      addBgm: config.postprocess.enableBgm,
      outroClipPath: resolveSceneOutroPath(scene),
    });

    let r2Key: string | null = null;
    let videoUrl = `/media/${finalFileName}`;

    if (config.r2.enabled) {
      await updateSupabaseJob(row.id, {
        status: "uploading",
        stage: "Uploading finished video to Cloudflare R2...",
        progress: 94,
        heartbeat_at: new Date().toISOString(),
      });

      const uploaded = await uploadVideoToR2({
        localFilePath: finalPath,
        r2Key: `videos/${row.user_id}/${row.id}.mp4`,
      });
      r2Key = uploaded.r2Key;
      videoUrl = uploaded.videoUrl;
    }

    await updateSupabaseJob(row.id, {
      status: "completed",
      stage: "Ready! Santa's video has arrived from the North Pole.",
      progress: 100,
      r2_key: r2Key,
      video_url: videoUrl,
      completed_at: new Date().toISOString(),
      heartbeat_at: new Date().toISOString(),
      locked_by: null,
    });

    // Clean up temporary render files (and local final MP4 once safely stored in R2)
    safeRemove(workDir);
    if (r2Key) {
      safeRemove(finalPath);
    }

    // Decoupled email notification: failure here does NOT fail the completed video
    const mail = await sendVideoReadyEmail({
      to: row.notify_email,
      childName: row.child_name,
      jobId: row.id,
    });

    await updateSupabaseJob(row.id, {
      ready_email_status: mail.sent ? "sent" : mail.skipped ? "pending" : "failed",
      ready_email_sent_at: mail.sent ? new Date().toISOString() : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Video generation failed";
    console.error(`[worker] job ${row.id} failed:`, err);

    const willRetry = row.attempts < row.max_attempts;
    if (willRetry) {
      const delayMs = getRetryDelayMs(row.attempts);
      const nextRetryAt = new Date(Date.now() + delayMs).toISOString();
      const delayLabel = formatRetryDelay(delayMs);

      await updateSupabaseJob(row.id, {
        provider: "any",
        status: "queued",
        stage: `Hit a snag (attempt ${row.attempts}/${row.max_attempts}) — retrying in ${delayLabel}...`,
        next_retry_at: nextRetryAt,
        error_message: message,
        locked_by: null,
        heartbeat_at: null,
      });
      console.log(
        `[worker] scheduled retry for job ${row.id} in ${delayLabel} (at ${nextRetryAt})`,
      );
    } else {
      safeRemove(workDir);

      await updateSupabaseJob(row.id, {
        status: "failed",
        stage: "Generation failed",
        next_retry_at: null,
        error_message: message,
        locked_by: null,
        heartbeat_at: null,
      });

      const refund = await refundSupabaseJob(row.id, message);
      if (refund.refunded && refund.amountCents) {
        console.log(
          `[worker] refunded $${(refund.amountCents / 100).toFixed(2)} for failed job ${row.id}`,
        );
      }

      const mail = await sendVideoFailedEmail({
        to: row.notify_email,
        childName: row.child_name,
        jobId: row.id,
        refundedCents:
          refund.refunded && refund.amountCents
            ? refund.amountCents
            : row.cost_cents > 0
              ? row.cost_cents
              : undefined,
      });

      await updateSupabaseJob(row.id, {
        failed_email_status: mail.sent ? "sent" : mail.skipped ? "pending" : "failed",
        failed_email_sent_at: mail.sent ? new Date().toISOString() : null,
      });

      if (mail.sent) {
        console.log(`[worker] sent failure email for job ${row.id} -> ${row.notify_email}`);
      }
    }
  } finally {
    clearInterval(heartbeatTimer);
  }
}

export interface WorkerLoopHandle {
  /** Stops claiming new jobs and resolves once any in-flight job finishes. */
  stop: () => Promise<void>;
  /** True while a job is actively being rendered. */
  isBusy: () => boolean;
}

/**
 * Starts a polling worker loop that claims jobs from `public.santa_video_jobs`.
 * Can be run inline inside the Express server (RUN_INLINE_WORKER=true) or as a
 * standalone local worker process on your GPU machine (Option B).
 */
export function startSupabaseWorkerLoop(options?: {
  workerId?: string;
  providers?: QueueTargetProvider[];
  cloudMode?: boolean;
  pollIntervalMs?: number;
  once?: boolean;
  drain?: boolean;
  onIdleExit?: () => void;
}): WorkerLoopHandle {
  const cloudMode = Boolean(options?.cloudMode);
  const provider = getVideoProvider();
  const providerName = (
    provider.name === "comfyui" || provider.name === "minimax" ? provider.name : "replicate"
  ) as VideoProviderName;
  const workerId =
    options?.workerId || `${os.hostname()}-${cloudMode ? "cloud" : providerName}-${process.pid}`;
  const staticProviders: QueueTargetProvider[] = options?.providers || [
    "any",
    providerName,
  ];
  const pollIntervalMs = options?.pollIntervalMs ?? config.queue.pollIntervalMs;
  const once = Boolean(options?.once);
  const drain = Boolean(options?.drain);

  let stopped = false;
  let busy = false;
  let activeJobPromise: Promise<void> | null = null;
  let sweepCounter = 0;

  const modeLabel = once ? " (once mode)" : drain ? " (drain mode)" : "";
  console.log(
    cloudMode
      ? `[worker] started (${workerId}) — cloud mode (routing controlled by Supabase santa_settings) every ${pollIntervalMs}ms${modeLabel}`
      : `[worker] started (${workerId}) — polling Supabase queue for [${staticProviders.join(", ")}] every ${pollIntervalMs}ms${modeLabel}`,
  );

  const tick = async () => {
    if (stopped || busy) return;
    busy = true;
    const run = (async () => {
      try {
        // Every ~12 ticks (~1 minute), recover stale jobs & retry failed ready emails
        sweepCounter += 1;
        if (sweepCounter === 1 || sweepCounter % 12 === 0) {
          const recovered = await requeueStaleSupabaseJobs(15);
          if (recovered > 0) {
            console.log(`[worker] recovered ${recovered} stale job(s)`);
          }
          await retryFailedReadyEmails();
          await retryPendingFailedEmails();
        }

        let claimProviders: QueueTargetProvider[] = staticProviders;
        let runChain: VideoProviderName[] | undefined;

        if (cloudMode) {
          const cloudChain = await resolveCloudProviderChain();
          if (cloudChain.length === 0) {
            console.log(
              "[worker] cloud providers disabled in santa_settings (local ComfyUI queue mode) — skipping job claim.",
            );
            if (once || drain) {
              stopped = true;
              clearInterval(timer);
              options?.onIdleExit?.();
            }
            return;
          }
          claimProviders = ["any", ...cloudChain];
          runChain = cloudChain;
        }

        const job = await claimNextSupabaseJob(workerId, claimProviders);
        if (job) {
          console.log(
            `[worker] claimed job ${job.id} for ${job.child_name} (attempt ${job.attempts}/${job.max_attempts})${
              runChain ? ` [chain: ${runChain.join(" -> ")}]` : ""
            }`,
          );
          await processSupabaseJob(job, runChain);
          console.log(`[worker] finished job ${job.id}`);
          if (once) {
            stopped = true;
            clearInterval(timer);
            options?.onIdleExit?.();
          } else if (drain && !stopped) {
            // Immediately check for another queued job without waiting for pollIntervalMs
            setTimeout(() => void tick(), 250);
          }
        } else if (once || drain) {
          console.log(
            `[worker] no queued jobs found (${once ? "--once" : "--drain"} mode); exiting.`,
          );
          stopped = true;
          clearInterval(timer);
          options?.onIdleExit?.();
        }
      } catch (err) {
        console.error("[worker] poll loop error:", err);
      } finally {
        busy = false;
        activeJobPromise = null;
      }
    })();

    activeJobPromise = run;
    await run;
  };

  // Run one tick right away, then poll on interval
  void tick();
  const timer = setInterval(() => void tick(), pollIntervalMs);

  return {
    isBusy: () => busy,
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      if (activeJobPromise) {
        await activeJobPromise;
      }
    },
  };
}
