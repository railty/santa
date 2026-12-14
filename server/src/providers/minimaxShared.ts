import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { concatClips, runFfmpeg } from "../postprocess/ffmpeg.js";
import { loadPrompt } from "../prompts.js";
import {
  getSantaScene,
  resolveSceneCameoPath,
  resolveScenePortraitPath,
  type SantaSceneSpec,
} from "../scenes.js";

export interface MiniMaxClipSpec {
  prompt: string;
  duration: number;
  includeCameo: boolean;
}

export interface MiniMaxLocalRefs {
  scene: SantaSceneSpec;
  portraitPath: string;
  voicePath: string;
  cameoPath: string | null;
}

export function guessMimeType(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".mp4")) return "video/mp4";
  return "application/octet-stream";
}

/**
 * Builds the 15s (1 clip) or 30s (2 x 15s clips) MiniMax-H3 prompt plan for the chosen scene.
 * Shared across the official MiniMax v2 API provider and the Replicate provider.
 */
export function buildMiniMaxClips(
  lines: string[],
  durationMode: "15s" | "30s",
  hasCameo: boolean,
  sceneInput?: SantaSceneSpec | string | null,
): MiniMaxClipSpec[] {
  const scene =
    sceneInput && typeof sceneInput === "object" ? sceneInput : getSantaScene(sceneInput);
  const cleanLines = lines.map((l) => l.trim()).filter(Boolean);

  if (durationMode === "15s") {
    const combined = cleanLines.join(" ");
    const cameoBeat = hasCameo ? `${scene.cameo.beat15s} ` : "";
    const prompt = loadPrompt(
      "minimax-replicate-15s.md",
      {
        cameraAndRoom: scene.setting.cameraAndRoom,
        santaAction15s: scene.setting.santaAction15s,
        cameoBeat,
        spokenText: combined,
        ambient: scene.setting.ambient,
      },
      { singleLine: true },
    );
    return [{ prompt, duration: 15, includeCameo: hasCameo }];
  }

  const splitIdx = Math.max(1, Math.ceil(cleanLines.length / 2));
  const part1Text = cleanLines.slice(0, splitIdx).join(" ");
  const part2Text = cleanLines.slice(splitIdx).join(" ") || part1Text;

  const prompt1 = loadPrompt(
    "minimax-replicate-30s-part1.md",
    {
      cameraAndRoom: scene.setting.cameraAndRoom,
      santaAction30sPart1: scene.setting.santaAction30sPart1,
      spokenText: part1Text,
      ambient: scene.setting.ambient,
    },
    { singleLine: true },
  );

  const cameoBeat = hasCameo ? `${scene.cameo.beat30s} ` : "";

  const prompt2 = loadPrompt(
    "minimax-replicate-30s-part2.md",
    {
      santaContinuation: scene.setting.santaContinuation,
      cameoBeat,
      spokenText: part2Text,
      ambientEnding: scene.setting.ambientEnding,
    },
    { singleLine: true },
  );

  return [
    { prompt: prompt1, duration: 15, includeCameo: false },
    { prompt: prompt2, duration: 15, includeCameo: hasCameo },
  ];
}

/**
 * Ensures Santa's scene portrait, optional scene cameo portrait, and 6-second voice MP3
 * exist locally before uploading to MiniMax or Replicate.
 */
export async function ensureMiniMaxRefs(sceneId?: string | null): Promise<MiniMaxLocalRefs> {
  const scene = getSantaScene(sceneId);
  const portraitPath = resolveScenePortraitPath(scene);
  if (!fs.existsSync(portraitPath)) {
    throw new Error(`Missing Santa portrait reference for scene "${scene.id}" at: ${portraitPath}`);
  }

  const cameoPath = resolveSceneCameoPath(scene);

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

  return { scene, portraitPath, voicePath, cameoPath };
}

export async function finalizeMiniMaxClips(
  renderedPaths: string[],
  workDir: string,
  onProgress: (stage: string, pct: number) => void,
): Promise<string> {
  if (renderedPaths.length === 1) {
    return renderedPaths[0];
  }
  onProgress("Stitching Santa clips seamlessly...", 82);
  let combinedPath = renderedPaths[0];
  for (let i = 1; i < renderedPaths.length; i++) {
    const isLast = i === renderedPaths.length - 1;
    const outPath = isLast
      ? path.join(workDir, "raw_combined.mp4")
      : path.join(workDir, `raw_combined_${i}.mp4`);
    combinedPath = await concatClips(combinedPath, renderedPaths[i], outPath);
  }
  return combinedPath;
}
