import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { extractLastFrame } from "../postprocess/ffmpeg.js";
import { uploadAssetToR2 } from "../services/r2.js";
import {
  buildMiniMaxClips,
  ensureMiniMaxRefs,
  finalizeMiniMaxClips,
  guessMimeType,
} from "./minimaxShared.js";
import type { VideoGenerationInput, VideoGenerationResult, VideoProvider } from "./types.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getBaseRespError(data: Record<string, unknown>): string | null {
  const baseResp = data.base_resp as Record<string, unknown> | undefined;
  if (!baseResp) return null;
  const code = Number(baseResp.status_code ?? 0);
  if (Number.isFinite(code) && code !== 0) {
    const msg = String(baseResp.status_msg || "Unknown MiniMax API error");
    return `MiniMax API error (${code}): ${msg}`;
  }
  return null;
}

class MiniMaxFilesApiUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MiniMaxFilesApiUnsupportedError";
  }
}

async function uploadViaMiniMaxFilesApi(
  baseUrl: string,
  apiKey: string,
  localPath: string,
): Promise<string> {
  const filename = path.basename(localPath);
  const mime = guessMimeType(localPath);
  const blob = new Blob([fs.readFileSync(localPath)], { type: mime });
  const form = new FormData();
  form.append("purpose", "video_generation_input");
  form.append("file", blob, filename);

  const res = await fetch(`${baseUrl}/v1/files/upload`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  if (res.status === 404 || res.status === 405 || res.status === 501) {
    throw new MiniMaxFilesApiUnsupportedError(
      `MiniMax /v1/files/upload returned HTTP ${res.status} on ${baseUrl}`,
    );
  }

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`MiniMax /v1/files/upload failed (${res.status}): ${rawText.slice(0, 400)}`);
  }

  const data = JSON.parse(rawText) as Record<string, unknown>;
  const apiErr = getBaseRespError(data);
  if (apiErr) throw new Error(apiErr);

  const fileObj = (data.file ?? data) as Record<string, unknown>;
  if (typeof fileObj.url === "string" && fileObj.url.startsWith("http")) {
    return fileObj.url;
  }
  const fileId = fileObj.file_id ?? fileObj.id;
  if (fileId !== undefined && fileId !== null && String(fileId).trim() !== "") {
    return `mm_file://${String(fileId).trim()}`;
  }

  throw new Error(`MiniMax /v1/files/upload returned no file_id: ${rawText.slice(0, 400)}`);
}

async function uploadRefFile(
  baseUrl: string,
  apiKey: string,
  localPath: string,
  jobId: string,
  label: string,
): Promise<string> {
  const mode = config.video.minimax.uploadMode;

  if (mode === "r2") {
    return uploadRefViaR2(localPath, jobId, label);
  }

  try {
    return await uploadViaMiniMaxFilesApi(baseUrl, apiKey, localPath);
  } catch (err) {
    if (mode === "auto" && err instanceof MiniMaxFilesApiUnsupportedError && config.r2.enabled) {
      console.warn(
        `[minimax] ${err.message}; falling back to Cloudflare R2 URL upload for ${path.basename(localPath)}`,
      );
      return uploadRefViaR2(localPath, jobId, label);
    }
    throw err;
  }
}

async function uploadRefViaR2(localPath: string, jobId: string, label: string): Promise<string> {
  if (!config.r2.enabled) {
    throw new Error(
      "MINIMAX_UPLOAD_MODE=r2 (or relay fallback) requires Cloudflare R2 env vars (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET).",
    );
  }
  const ext = path.extname(localPath) || ".bin";
  const hash = crypto.createHash("sha1").update(`${jobId}:${label}:${Date.now()}`).digest("hex").slice(0, 10);
  const r2Key = `tmp/minimax-refs/${jobId}/${label}_${hash}${ext}`;
  const { url } = await uploadAssetToR2({
    localFilePath: localPath,
    r2Key,
    contentType: guessMimeType(localPath),
  });
  return url;
}

async function createVideoTask(
  baseUrl: string,
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const res = await fetch(`${baseUrl}/v2/video_generation`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`MiniMax /v2/video_generation failed (${res.status}): ${rawText.slice(0, 500)}`);
  }

  const data = JSON.parse(rawText) as Record<string, unknown>;
  const apiErr = getBaseRespError(data);
  if (apiErr) throw new Error(apiErr);

  const taskObj = data.task as Record<string, unknown> | undefined;
  const taskId = data.task_id ?? taskObj?.id ?? data.id;
  if (!taskId) {
    throw new Error(`MiniMax /v2/video_generation returned no task_id: ${rawText.slice(0, 400)}`);
  }
  return String(taskId);
}

async function resolveFileDownloadUrl(
  baseUrl: string,
  apiKey: string,
  fileId: string,
): Promise<string> {
  const res = await fetch(`${baseUrl}/v1/files/retrieve?file_id=${encodeURIComponent(fileId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`MiniMax /v1/files/retrieve failed (${res.status}): ${rawText.slice(0, 400)}`);
  }
  const data = JSON.parse(rawText) as Record<string, unknown>;
  const apiErr = getBaseRespError(data);
  if (apiErr) throw new Error(apiErr);
  const fileObj = (data.file ?? data) as Record<string, unknown>;
  const downloadUrl = fileObj.download_url ?? fileObj.url;
  if (typeof downloadUrl !== "string" || !downloadUrl) {
    throw new Error(`MiniMax /v1/files/retrieve returned no download_url: ${rawText.slice(0, 400)}`);
  }
  return downloadUrl;
}

async function pollVideoTask(
  baseUrl: string,
  apiKey: string,
  taskId: string,
  onTick: (elapsedSec: number, status: string) => void,
): Promise<string> {
  const pollMs = config.video.minimax.pollIntervalMs;
  const timeoutMs = config.video.minimax.timeoutMs;
  const startTime = Date.now();

  while (true) {
    const elapsedMs = Date.now() - startTime;
    if (elapsedMs > timeoutMs) {
      throw new Error(`MiniMax task ${taskId} timed out after ${Math.round(timeoutMs / 1000)}s`);
    }

    const res = await fetch(`${baseUrl}/v2/query/video_generation/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`MiniMax query failed (${res.status}): ${rawText.slice(0, 400)}`);
    }

    const data = JSON.parse(rawText) as Record<string, unknown>;
    const apiErr = getBaseRespError(data);
    if (apiErr) throw new Error(apiErr);

    const task = (data.task ?? data) as Record<string, unknown>;
    const rawStatus = String(task.status ?? "processing");
    const status = rawStatus.toLowerCase();

    if (status === "succeeded" || status === "success" || status === "completed") {
      const content = task.content as Record<string, unknown> | undefined;
      const directUrl =
        (typeof content?.url === "string" && content.url) ||
        (typeof task.video_url === "string" && task.video_url) ||
        (typeof data.video_url === "string" && data.video_url);
      if (directUrl) {
        return directUrl;
      }

      const fileId = task.file_id ?? data.file_id;
      if (fileId) {
        return resolveFileDownloadUrl(baseUrl, apiKey, String(fileId));
      }

      throw new Error(`MiniMax task ${taskId} succeeded without video URL: ${rawText.slice(0, 400)}`);
    }

    if (status === "failed" || status === "fail" || status === "cancelled" || status === "canceled") {
      const reason =
        task.error ?? task.error_message ?? data.error ?? rawText.slice(0, 400);
      throw new Error(`MiniMax task ${taskId} ${rawStatus}: ${typeof reason === "string" ? reason : JSON.stringify(reason)}`);
    }

    onTick(Math.round(elapsedMs / 1000), rawStatus);
    await sleep(pollMs);
  }
}

async function downloadToFile(url: string, destPath: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download MiniMax video (${res.status}) from ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
}

/**
 * Official MiniMax v2 API provider (works with https://api.minimax.io,
 * https://api.minimaxi.com, https://metaso.cn/api/minimax, and any compatible relay).
 */
export class MiniMaxVideoProvider implements VideoProvider {
  readonly name = "minimax";
  readonly displayName = `MiniMax v2 (${config.video.minimax.model} ${config.video.minimax.resolution} @ ${config.video.minimax.baseUrl})`;

  async generate(input: VideoGenerationInput): Promise<VideoGenerationResult> {
    const { apiKey, baseUrl, model, resolution } = config.video.minimax;
    if (!apiKey) {
      throw new Error("Missing MINIMAX_API_KEY in .env");
    }

    input.onProgress("Uploading Santa scene portrait & voice references to MiniMax...", 15);
    const { scene, portraitPath, voicePath, cameoPath } = await ensureMiniMaxRefs(input.sceneId);

    const [portraitRef, voiceRef, cameoRef] = await Promise.all([
      uploadRefFile(baseUrl, apiKey, portraitPath, input.jobId, `santa_${scene.id}`),
      uploadRefFile(baseUrl, apiKey, voicePath, input.jobId, "santa_voice"),
      cameoPath
        ? uploadRefFile(baseUrl, apiKey, cameoPath, input.jobId, scene.cameo.character)
        : Promise.resolve(null),
    ]);

    const clipsSpec = buildMiniMaxClips(input.lines, input.durationMode, Boolean(cameoRef), scene);
    fs.mkdirSync(input.workDir, { recursive: true });

    const renderedPaths: string[] = [];
    let prevLastFrameRef: string | null = null;

    for (let i = 0; i < clipsSpec.length; i++) {
      const clip = clipsSpec[i];
      const clipNum = i + 1;
      const baseProgress = 25 + Math.round((i / clipsSpec.length) * 55);
      const spanProgress = Math.round(55 / clipsSpec.length);

      input.onProgress(
        `Submitting ${scene.shortLabel} Clip ${clipNum}/${clipsSpec.length} (${clip.duration}s @ ${resolution}) to ${model}...`,
        baseProgress,
      );

      const content: Array<Record<string, unknown>> = [
        { type: "text", text: clip.prompt },
      ];

      // Note: MiniMax v2 forbids combining role="first_frame" with role="reference_audio",
      // so Clip 2 passes Clip 1's last frame as role="reference_image" alongside Santa's portrait.
      const refImages = prevLastFrameRef ? [prevLastFrameRef, portraitRef] : [portraitRef];
      if (clip.includeCameo && cameoRef) {
        refImages.push(cameoRef);
      }

      for (const imgUrl of refImages) {
        content.push({
          type: "image_url",
          image_url: { url: imgUrl },
          role: "reference_image",
        });
      }

      content.push({
        type: "audio_url",
        audio_url: { url: voiceRef },
        role: "reference_audio",
      });

      const payload: Record<string, unknown> = {
        model,
        content,
        duration: clip.duration,
        ratio: "9:16",
        resolution,
      };

      const taskId = await createVideoTask(baseUrl, apiKey, payload);
      const videoUrl = await pollVideoTask(baseUrl, apiKey, taskId, (elapsedSec, status) => {
        const subPct = Math.min(spanProgress - 4, Math.round((elapsedSec / 180) * (spanProgress - 4)));
        input.onProgress(
          `Rendering Clip ${clipNum}/${clipsSpec.length} on ${model} (${status}, ${elapsedSec}s)...`,
          Math.min(80, baseProgress + subPct),
        );
      });

      const clipPath = path.join(input.workDir, `clip_${clipNum}.mp4`);
      await downloadToFile(videoUrl, clipPath);
      renderedPaths.push(clipPath);

      if (i < clipsSpec.length - 1) {
        input.onProgress(`Extracting continuity frame for Clip ${clipNum + 1}...`, baseProgress + spanProgress - 2);
        const lastPng = path.join(input.workDir, `clip_${clipNum}_last.png`);
        await extractLastFrame(clipPath, lastPng);
        prevLastFrameRef = await uploadRefFile(
          baseUrl,
          apiKey,
          lastPng,
          input.jobId,
          `clip_${clipNum}_last`,
        );
      }
    }

    const rawVideoPath = await finalizeMiniMaxClips(renderedPaths, input.workDir, input.onProgress);
    return { rawVideoPath };
  }
}
