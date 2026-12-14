import fs from "node:fs";
import path from "node:path";
import Replicate from "replicate";
import { config, type ReplicateModelKey, type ReplicateResolution } from "../config.js";
import { extractLastFrame } from "../postprocess/ffmpeg.js";
import {
  buildMiniMaxClips,
  ensureMiniMaxRefs,
  finalizeMiniMaxClips,
  guessMimeType,
} from "./minimaxShared.js";
import type { VideoGenerationInput, VideoGenerationResult, VideoProvider } from "./types.js";

interface ReplicateModelSpec {
  slug: `${string}/${string}`;
  resolutions: readonly ReplicateResolution[];
  defaultResolution: ReplicateResolution;
}

const REPLICATE_MODELS: Record<ReplicateModelKey, ReplicateModelSpec> = {
  "h3-lite": {
    slug: "minimax/h3-lite",
    resolutions: ["480P", "768P"],
    defaultResolution: "480P",
  },
  "h3-highspeed": {
    slug: "minimax/h3-highspeed",
    resolutions: ["768P"],
    defaultResolution: "768P",
  },
  h3: {
    slug: "minimax/h3",
    resolutions: ["768P", "2K"],
    defaultResolution: "768P",
  },
};

async function saveReplicateOutput(output: unknown, destPath: string): Promise<void> {
  // Replicate SDK v1 returns a FileOutput (ReadableStream / has .url() / .blob()) or URL string
  if (typeof output === "string") {
    const res = await fetch(output);
    if (!res.ok) throw new Error(`Failed to download Replicate output (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);
    return;
  }

  if (output && typeof output === "object") {
    const obj = output as Record<string, unknown>;
    if (typeof obj.blob === "function") {
      const blob = (await (obj.blob as () => Promise<Blob>)()) as Blob;
      const buf = Buffer.from(await blob.arrayBuffer());
      fs.writeFileSync(destPath, buf);
      return;
    }
    if (typeof obj.url === "function") {
      const urlVal = String((obj.url as () => unknown)());
      const res = await fetch(urlVal);
      if (!res.ok) throw new Error(`Failed to download Replicate output (${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(destPath, buf);
      return;
    }
  }

  throw new Error("Unsupported output format returned by Replicate SDK.");
}

export class ReplicateVideoProvider implements VideoProvider {
  readonly name = "replicate";
  readonly displayName = `Replicate (${config.video.replicate.model} ${config.video.replicate.resolution})`;

  async generate(input: VideoGenerationInput): Promise<VideoGenerationResult> {
    if (!config.video.replicate.apiToken) {
      throw new Error("Missing REPLICATE_API_TOKEN in .env");
    }

    const modelKey = config.video.replicate.model;
    const spec = REPLICATE_MODELS[modelKey] ?? REPLICATE_MODELS["h3-lite"];
    const resolution = spec.resolutions.includes(config.video.replicate.resolution)
      ? config.video.replicate.resolution
      : spec.defaultResolution;

    const replicate = new Replicate({ auth: config.video.replicate.apiToken });

    input.onProgress("Uploading Santa scene portrait & voice references to Replicate...", 15);
    const { scene, portraitPath, voicePath, cameoPath } = await ensureMiniMaxRefs(input.sceneId);

    const uploadFile = async (localPath: string) => {
      const blob = new Blob([fs.readFileSync(localPath)], { type: guessMimeType(localPath) });
      const created = await replicate.files.create(blob, { filename: path.basename(localPath) });
      return created.urls.get;
    };

    const [portraitUrl, voiceUrl, cameoUrl] = await Promise.all([
      uploadFile(portraitPath),
      uploadFile(voicePath),
      cameoPath ? uploadFile(cameoPath) : Promise.resolve(null),
    ]);

    const clipsSpec = buildMiniMaxClips(input.lines, input.durationMode, Boolean(cameoUrl), scene);
    fs.mkdirSync(input.workDir, { recursive: true });

    const renderedPaths: string[] = [];
    let prevLastFrameUrl: string | null = null;

    for (let i = 0; i < clipsSpec.length; i++) {
      const clip = clipsSpec[i];
      const clipNum = i + 1;
      const baseProgress = 25 + Math.round((i / clipsSpec.length) * 55);
      input.onProgress(
        `Rendering ${scene.shortLabel} Clip ${clipNum}/${clipsSpec.length} (${clip.duration}s @ ${resolution}) on ${spec.slug}...`,
        baseProgress,
      );

      const refImages = prevLastFrameUrl ? [prevLastFrameUrl, portraitUrl] : [portraitUrl];
      if (clip.includeCameo && cameoUrl) {
        refImages.push(cameoUrl);
      }
      const payload: Record<string, unknown> = {
        prompt: clip.prompt,
        reference_image_urls: refImages,
        reference_audio_urls: [voiceUrl],
        duration: clip.duration,
        ratio: "9:16",
      };
      if (modelKey !== "h3-highspeed") {
        payload.resolution = resolution;
      }

      const output = await replicate.run(spec.slug, { input: payload });
      const clipPath = path.join(input.workDir, `clip_${clipNum}.mp4`);
      await saveReplicateOutput(output, clipPath);
      renderedPaths.push(clipPath);

      if (i < clipsSpec.length - 1) {
        input.onProgress(`Extracting continuity frame for Clip ${clipNum + 1}...`, baseProgress + 22);
        const lastPng = path.join(input.workDir, `clip_${clipNum}_last.png`);
        await extractLastFrame(clipPath, lastPng);
        prevLastFrameUrl = await uploadFile(lastPng);
      }
    }

    const rawVideoPath = await finalizeMiniMaxClips(renderedPaths, input.workDir, input.onProgress);
    return { rawVideoPath };
  }
}
