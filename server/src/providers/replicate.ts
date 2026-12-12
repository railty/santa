import fs from "node:fs";
import path from "node:path";
import Replicate from "replicate";
import { config, type ReplicateModelKey, type ReplicateResolution } from "../config.js";
import { concatClips, extractLastFrame, runFfmpeg } from "../postprocess/ffmpeg.js";
import { loadPrompt } from "../prompts.js";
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

function buildReplicateClips(
  lines: string[],
  durationMode: "15s" | "30s",
  hasMrsClaus: boolean,
): Array<{ prompt: string; duration: number; includeMrsClaus: boolean }> {
  const cleanLines = lines.map((l) => l.trim()).filter(Boolean);

  if (durationMode === "15s") {
    const combined = cleanLines.join(" ");
    const mrsClausBeat = hasMrsClaus
      ? `${loadPrompt("mrs-claus-replicate-15s.md", {}, { singleLine: true })} `
      : "";
    const prompt = loadPrompt(
      "minimax-replicate-15s.md",
      { mrsClausBeat, spokenText: combined },
      { singleLine: true },
    );
    return [{ prompt, duration: 15, includeMrsClaus: hasMrsClaus }];
  }

  const splitIdx = Math.max(1, Math.ceil(cleanLines.length / 2));
  const part1Text = cleanLines.slice(0, splitIdx).join(" ");
  const part2Text = cleanLines.slice(splitIdx).join(" ") || part1Text;

  const prompt1 = loadPrompt(
    "minimax-replicate-30s-part1.md",
    { spokenText: part1Text },
    { singleLine: true },
  );

  const mrsClausBeat = hasMrsClaus
    ? `${loadPrompt("mrs-claus-replicate-30s.md", {}, { singleLine: true })} `
    : "";

  const prompt2 = loadPrompt(
    "minimax-replicate-30s-part2.md",
    { mrsClausBeat, spokenText: part2Text },
    { singleLine: true },
  );

  return [
    { prompt: prompt1, duration: 15, includeMrsClaus: false },
    { prompt: prompt2, duration: 15, includeMrsClaus: hasMrsClaus },
  ];
}

async function ensureReplicateRefs(): Promise<{
  portraitPath: string;
  voicePath: string;
  mrsClausPath: string | null;
}> {
  const portraitPath = config.assets.santaPortraitPath;
  if (!fs.existsSync(portraitPath)) {
    throw new Error(`Missing Santa portrait reference at: ${portraitPath}`);
  }

  const mrsClausPath =
    config.video.enableMrsClausCameo && fs.existsSync(config.assets.mrsClausPortraitPath)
      ? config.assets.mrsClausPortraitPath
      : null;

  const voicePath = config.assets.santaVoicePath;
  if (!fs.existsSync(voicePath)) {
    const srcVid = config.assets.santaRefVideoPath;
    if (!fs.existsSync(srcVid)) {
      throw new Error(
        `Missing Santa voice reference (${voicePath}) and fallback speaking video (${srcVid}).`,
      );
    }
    fs.mkdirSync(path.dirname(voicePath), { recursive: true });
    await runFfmpeg([
      "-ss",
      "0",
      "-t",
      "6",
      "-i",
      srcVid,
      "-vn",
      "-ar",
      "48000",
      "-ac",
      "1",
      "-b:a",
      "192k",
      voicePath,
    ]);
  }

  return { portraitPath, voicePath, mrsClausPath };
}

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

    input.onProgress("Uploading Santa portrait & voice references to Replicate...", 15);
    const { portraitPath, voicePath, mrsClausPath } = await ensureReplicateRefs();

    const portraitBlob = new Blob([fs.readFileSync(portraitPath)], {
      type: portraitPath.endsWith(".png") ? "image/png" : "image/jpeg",
    });
    const voiceBlob = new Blob([fs.readFileSync(voicePath)], {
      type: voicePath.endsWith(".wav") ? "audio/wav" : "audio/mpeg",
    });

    const [portraitFile, voiceFile, mrsClausFile] = await Promise.all([
      replicate.files.create(portraitBlob, { filename: path.basename(portraitPath) }),
      replicate.files.create(voiceBlob, { filename: path.basename(voicePath) }),
      mrsClausPath
        ? replicate.files.create(
            new Blob([fs.readFileSync(mrsClausPath)], {
              type: mrsClausPath.endsWith(".png") ? "image/png" : "image/jpeg",
            }),
            { filename: path.basename(mrsClausPath) },
          )
        : Promise.resolve(null),
    ]);

    const portraitUrl = portraitFile.urls.get;
    const voiceUrl = voiceFile.urls.get;
    const mrsClausUrl = mrsClausFile?.urls.get ?? null;

    const clipsSpec = buildReplicateClips(input.lines, input.durationMode, Boolean(mrsClausUrl));
    fs.mkdirSync(input.workDir, { recursive: true });

    const renderedPaths: string[] = [];
    let prevLastFrameUrl: string | null = null;

    for (let i = 0; i < clipsSpec.length; i++) {
      const clip = clipsSpec[i];
      const clipNum = i + 1;
      const baseProgress = 25 + Math.round((i / clipsSpec.length) * 55);
      input.onProgress(
        `Rendering Santa Clip ${clipNum}/${clipsSpec.length} (${clip.duration}s @ ${resolution}) on ${spec.slug}...`,
        baseProgress,
      );

      const refImages = prevLastFrameUrl ? [prevLastFrameUrl, portraitUrl] : [portraitUrl];
      if (clip.includeMrsClaus && mrsClausUrl) {
        refImages.push(mrsClausUrl);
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
        const lastBlob = new Blob([fs.readFileSync(lastPng)], { type: "image/png" });
        const uploaded = await replicate.files.create(lastBlob, {
          filename: path.basename(lastPng),
        });
        prevLastFrameUrl = uploaded.urls.get;
      }
    }

    if (renderedPaths.length === 1) {
      return { rawVideoPath: renderedPaths[0] };
    }

    input.onProgress("Stitching Santa clips seamlessly...", 82);
    const combinedPath = path.join(input.workDir, "santa_combined.mp4");
    await concatClips(renderedPaths[0], renderedPaths[1], combinedPath);
    return { rawVideoPath: combinedPath };
  }
}
