import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { createAdminRouter } from "./admin.js";
import { config } from "./config.js";
import { jobStore, type VideoJob } from "./jobs/jobStore.js";
import {
  enqueueSupabaseJobWithCredit,
  getCreditSummary,
  getSupabaseJob,
  listUserSupabaseJobs,
  redeemCoupon,
  rowToVideoJob,
  updateSupabaseJob,
} from "./jobs/supabaseQueue.js";
import { generateSantaScriptChat } from "./llm/santaScript.js";
import { masterVideo } from "./postprocess/ffmpeg.js";
import { getVideoProvider } from "./providers/index.js";
import {
  getSantaScene,
  resolveSceneId,
  resolveSceneOutroPath,
  type SantaSceneId,
} from "./scenes.js";
import { sendVideoQueuedEmail } from "./services/email.js";
import {
  createSupportTicket,
  getSupportRepoConfig,
  listSupportTickets,
  type SupportSubmissionInput,
} from "./services/support.js";
import { resolveOptionalUser, supabaseAdmin, verifyAuthenticatedUser } from "./services/supabase.js";
import { startSupabaseWorkerLoop } from "./worker/processJob.js";

const SERVER_VERSION: string = (() => {
  try {
    const raw = fs.readFileSync(new URL("../package.json", import.meta.url), "utf-8");
    return (JSON.parse(raw) as { version?: string }).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

const app = express();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// Serve generated videos with Range support for smooth HTML5 <video> playback
fs.mkdirSync(config.mediaOutDir, { recursive: true });
app.use("/media", express.static(config.mediaOutDir));

// Serve Santa portrait thumbnail for the chat UI avatar
app.get("/api/santa-avatar", (_req, res) => {
  if (fs.existsSync(config.assets.santaPortraitPath)) {
    res.sendFile(config.assets.santaPortraitPath);
    return;
  }
  res.status(404).end();
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/config", (_req, res) => {
  const provider = getVideoProvider();
  res.json({
    version: SERVER_VERSION,
    llm: {
      provider: config.llm.provider,
      model: config.llm.model,
    },
    video: {
      provider: provider.name,
      displayName: provider.displayName,
    },
    postprocess: {
      outroEnabled: config.postprocess.enableOutro && fs.existsSync(config.postprocess.outroClipPath),
      bgmEnabled: config.postprocess.enableBgm && fs.existsSync(config.postprocess.bgmFilePath),
    },
    queue: {
      mode: config.queue.mode,
      emailEnabled: config.email.enabled,
    },
  });
});

const ALLOWED_SAMPLE_VIDEO_IDS = new Set([
  "fireplace_cabin",
  "cookie_kitchen",
  "northern_lights",
  "toy_workshop",
  "reindeer_stable",
  "mailroom_globe",
]);

app.post("/api/events/sample-video", async (req, res) => {
  const body = (req.body ?? {}) as { videoId?: unknown; source?: unknown };
  const videoId = typeof body.videoId === "string" ? body.videoId.trim() : "";
  if (!ALLOWED_SAMPLE_VIDEO_IDS.has(videoId)) {
    res.status(400).json({ error: "Invalid videoId" });
    return;
  }
  const source = body.source === "scene_picker" ? "scene_picker" : "chat_starter";

  if (supabaseAdmin) {
    void (async () => {
      try {
        const user = await resolveOptionalUser(req.header("authorization"));
        const { error } = await supabaseAdmin.from("santa_sample_video_clicks").insert({
          video_id: videoId,
          source,
          user_id: user?.id ?? null,
        });
        if (error) {
          console.warn("[sample-video-click] Supabase insert failed:", error.message);
        }
      } catch (err) {
        console.warn("[sample-video-click] Failed to record click:", err);
      }
    })();
  }

  res.status(202).json({ ok: true });
});

app.use("/api/admin", createAdminRouter());

app.get("/api/support/config", (_req, res) => {
  const cfg = getSupportRepoConfig();
  res.json({
    configured: cfg.configured,
    projectId: "santa",
    repo: cfg.configured ? cfg.repoFull : undefined,
  });
});

app.get("/api/support/tickets", async (req, res) => {
  const raw = String(req.query.numbers || "");
  const numbers = raw
    .split(",")
    .map((n) => Number.parseInt(n.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  try {
    const tickets = await listSupportTickets(numbers);
    res.json({ success: true, tickets });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load tickets";
    res.status(500).json({ error: message });
  }
});

app.post("/api/support", express.json({ limit: "25mb" }), async (req, res) => {
  try {
    const result = await createSupportTicket(req.body as SupportSubmissionInput);
    res.status(result.status).json(result.payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to submit support request";
    res.status(500).json({ error: message });
  }
});

const ChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().min(1),
      }),
    )
    .min(1),
  durationMode: z.enum(["15s", "30s"]).default("30s"),
});

app.post("/api/chat", async (req, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat request", details: parsed.error.flatten() });
    return;
  }

  try {
    const result = await generateSantaScriptChat(parsed.data.messages, parsed.data.durationMode);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate Santa script";
    console.error("[/api/chat] error:", err);
    res.status(500).json({ error: message });
  }
});

const GenerateVideoSchema = z.object({
  childName: z.string().trim().min(1).max(80),
  lines: z.array(z.string().trim().min(1)).min(1).max(6),
  durationMode: z.enum(["15s", "30s"]).default("30s"),
  sceneId: z.string().trim().optional(),
  idempotencyKey: z.string().trim().max(128).optional(),
});

function slugify(text: string): string {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "kid"
  );
}

async function runVideoJob(
  jobId: string,
  params: { childName: string; lines: string[]; durationMode: "15s" | "30s"; sceneId: SantaSceneId },
): Promise<void> {
  const provider = getVideoProvider();
  const scene = getSantaScene(params.sceneId);
  const slug = slugify(params.childName);
  const shortId = jobId.slice(0, 8);
  const workDir = path.join(config.mediaOutDir, "_work", `${slug}_${shortId}`);
  const finalFileName = `santa_for_${slug}_${params.durationMode}_${shortId}.mp4`;
  const finalPath = path.join(config.mediaOutDir, finalFileName);

  jobStore.update(jobId, {
    status: "running",
    stage: `Starting ${provider.displayName} (${scene.shortLabel})...`,
    progress: 10,
  });

  try {
    const { rawVideoPath } = await provider.generate({
      jobId,
      childName: params.childName,
      lines: params.lines,
      durationMode: params.durationMode,
      sceneId: params.sceneId,
      workDir,
      onProgress: (stage, progress) => {
        jobStore.update(jobId, { status: "running", stage, progress });
      },
    });

    jobStore.update(jobId, {
      status: "running",
      stage: `Post-processing: upscaling, adding ${scene.shortLabel} outro & Christmas BGM...`,
      progress: 88,
    });

    const mastered = await masterVideo(rawVideoPath, finalPath, {
      addOutro: config.postprocess.enableOutro,
      addBgm: config.postprocess.enableBgm,
      outroClipPath: resolveSceneOutroPath(scene),
    });

    jobStore.update(jobId, {
      status: "completed",
      stage: "Ready! Santa's video has arrived from the North Pole.",
      progress: 100,
      videoUrl: `/media/${finalFileName}`,
      durationSec: Number(mastered.durationSec.toFixed(1)),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Video generation failed";
    console.error(`[job ${jobId}] failed:`, err);
    jobStore.update(jobId, {
      status: "failed",
      stage: "Generation failed",
      error: message,
    });
  }
}

app.post("/api/videos", async (req, res) => {
  const parsed = GenerateVideoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid video request", details: parsed.error.flatten() });
    return;
  }

  const resolvedSceneId = resolveSceneId(parsed.data.sceneId);

  // Persistent Supabase Queue mode: require verified email/Google user, enqueue job, send "in queue" email
  if (config.queue.mode === "supabase") {
    const auth = await verifyAuthenticatedUser(req.headers.authorization);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const headerKey =
      typeof req.headers["idempotency-key"] === "string"
        ? req.headers["idempotency-key"].trim().slice(0, 128)
        : "";
    const idempotencyKey = headerKey || parsed.data.idempotencyKey || null;

    try {
      const result = await enqueueSupabaseJobWithCredit({
        userId: auth.user.id,
        notifyEmail: auth.user.email,
        childName: parsed.data.childName,
        lines: parsed.data.lines,
        durationMode: parsed.data.durationMode,
        sceneId: resolvedSceneId,
        idempotencyKey,
      });

      if (!result.ok) {
        const status = result.code === "INSUFFICIENT_CREDITS" ? 402 : 400;
        res.status(status).json({
          error: result.error || "Not enough credits to generate this video.",
          code: result.code,
          balanceCents: result.balanceCents,
          costCents: result.costCents,
        });
        return;
      }

      const row = result.job;
      if (!row) {
        res.status(500).json({ error: "Failed to enqueue video job" });
        return;
      }

      if (result.deduplicated) {
        const job = await rowToVideoJob(row);
        res.status(200).json({
          job,
          balanceCents: result.balanceCents,
          costCents: 0,
          deduplicated: true,
        });
        return;
      }

      // Fire-and-forget "in queue" email from the server so the response returns immediately
      void sendVideoQueuedEmail({
        to: auth.user.email,
        childName: parsed.data.childName,
        jobId: row.id,
        durationMode: parsed.data.durationMode,
      }).then((mail) =>
        updateSupabaseJob(row.id, {
          queued_email_status: mail.sent ? "sent" : mail.skipped ? "pending" : "failed",
          queued_email_sent_at: mail.sent ? new Date().toISOString() : null,
        }),
      );

      const job = await rowToVideoJob(row);
      res.status(202).json({
        job,
        balanceCents: result.balanceCents,
        costCents: result.costCents,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to enqueue video job";
      console.error("[/api/videos] enqueue error:", err);
      res.status(500).json({ error: message });
    }
    return;
  }

  // Fallback in-memory mode (when SUPABASE_SERVICE_ROLE_KEY is not configured)
  const provider = getVideoProvider();
  const job = jobStore.create({
    childName: parsed.data.childName,
    durationMode: parsed.data.durationMode,
    sceneId: resolvedSceneId,
    provider: provider.displayName,
  });

  // Fire-and-forget async pipeline; frontend tracks via SSE / polling
  void runVideoJob(job.id, {
    childName: parsed.data.childName,
    lines: parsed.data.lines,
    durationMode: parsed.data.durationMode,
    sceneId: resolvedSceneId,
  });

  res.status(202).json({ job });
});

app.get("/api/credits", async (req, res) => {
  if (config.queue.mode !== "supabase") {
    res.json({
      balanceCents: 1000,
      hasWallet: false,
      isAnonymous: true,
      pricing: {
        welcomeCreditCents: 1000,
        price15sCents: 499,
        price30sCents: 899,
        allowedTopupCents: [1000, 2500, 5000, 10000],
      },
      ledger: [],
    });
    return;
  }

  try {
    const user = await resolveOptionalUser(req.headers.authorization);
    const summary = await getCreditSummary(user?.id ?? null, 25);
    res.json({
      ...summary,
      isAnonymous: user ? user.isAnonymous : true,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load credit balance";
    res.status(500).json({ error: message });
  }
});

app.post("/api/coupons/redeem", async (req, res) => {
  if (config.queue.mode !== "supabase") {
    res.status(400).json({ error: "Coupons require Supabase mode." });
    return;
  }

  const auth = await verifyAuthenticatedUser(req.headers.authorization);
  if (!auth.ok) {
    res.status(auth.status).json({
      error:
        auth.status === 403
          ? "Please add your email or sign in with Google before redeeming a coupon code."
          : auth.error,
      code: "AUTH_REQUIRED",
    });
    return;
  }

  const code = typeof req.body?.code === "string" ? req.body.code.trim().toUpperCase() : "";
  if (!/^[A-Z]{6}$/.test(code)) {
    res.status(400).json({
      error: "Coupon code must be exactly 6 letters (A-Z).",
      code: "INVALID_FORMAT",
    });
    return;
  }

  try {
    const result = await redeemCoupon(auth.user.id, code);
    if (!result.ok) {
      res.status(400).json({
        error: result.error || "Invalid coupon code",
        code: result.code,
      });
      return;
    }
    res.json({
      ok: true,
      code: result.code,
      amountCents: result.amountCents,
      balanceCents: result.balanceCents,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to redeem coupon code";
    res.status(500).json({ error: message });
  }
});

app.get("/api/my-jobs", async (req, res) => {
  if (config.queue.mode !== "supabase") {
    res.json({ jobs: jobStore.list() });
    return;
  }

  const auth = await verifyAuthenticatedUser(req.headers.authorization);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  try {
    const rows = await listUserSupabaseJobs(auth.user.id);
    const jobs = await Promise.all(rows.map(rowToVideoJob));
    res.json({ jobs });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch jobs";
    res.status(500).json({ error: message });
  }
});

app.get("/api/jobs/:id", async (req, res) => {
  if (config.queue.mode === "supabase") {
    try {
      const row = await getSupabaseJob(req.params.id);
      if (!row) {
        res.status(404).json({ error: "Job not found" });
        return;
      }
      const job = await rowToVideoJob(row);
      res.json({ job });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load job";
      res.status(500).json({ error: message });
    }
    return;
  }

  const job = jobStore.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }
  res.json({ job });
});

app.get("/api/jobs/:id/events", async (req, res) => {
  if (config.queue.mode === "supabase") {
    const initialRow = await getSupabaseJob(req.params.id).catch(() => null);
    if (!initialRow) {
      res.status(404).json({ error: "Job not found" });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    let closed = false;
    let lastUpdatedAt = "";

    const pushRow = async (row: Awaited<ReturnType<typeof getSupabaseJob>>) => {
      if (closed || !row) return;
      if (row.updated_at === lastUpdatedAt) return;
      lastUpdatedAt = row.updated_at;
      const payload = await rowToVideoJob(row);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      if (payload.status === "completed" || payload.status === "failed") {
        cleanup();
        res.end();
      }
    };

    const pollTimer = setInterval(() => {
      void getSupabaseJob(req.params.id)
        .then((row) => pushRow(row))
        .catch(() => {
          // retry on next tick
        });
    }, 3000);

    const heartbeat = setInterval(() => {
      if (!closed) res.write(": ping\n\n");
    }, 15_000);

    const cleanup = () => {
      closed = true;
      clearInterval(pollTimer);
      clearInterval(heartbeat);
    };

    req.on("close", cleanup);
    await pushRow(initialRow);
    return;
  }

  const job = jobStore.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (payload: VideoJob) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    if (payload.status === "completed" || payload.status === "failed") {
      cleanup();
      res.end();
    }
  };

  const onUpdate = (updated: VideoJob) => send(updated);
  const heartbeat = setInterval(() => {
    res.write(": ping\n\n");
  }, 15_000);

  const cleanup = () => {
    clearInterval(heartbeat);
    jobStore.off(`job:${job.id}`, onUpdate);
  };

  req.on("close", cleanup);
  jobStore.on(`job:${job.id}`, onUpdate);

  // Immediately push current state
  send(job);
});

app.listen(config.port, () => {
  const provider = getVideoProvider();
  console.log(`Santa Server listening on http://localhost:${config.port}`);
  console.log(`  LLM:    ${config.llm.provider} / ${config.llm.model}`);
  console.log(`  Video:  ${provider.displayName}`);
  console.log(`  Queue:  ${config.queue.mode} (inline worker: ${config.queue.runInlineWorker})`);
  console.log(`  R2:     ${config.r2.enabled ? config.r2.bucket : "disabled (local /media)"}`);
  console.log(`  Email:  ${config.email.enabled ? config.email.username : "disabled"}`);
  console.log(`  Media:  ${config.mediaOutDir}`);

  if (config.queue.mode === "supabase" && config.queue.runInlineWorker) {
    startSupabaseWorkerLoop();
  }
});
