import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_DIR = path.resolve(__dirname, "..");
export const REPO_ROOT = path.resolve(SERVER_DIR, "..");

// Load root .env first, then optional server/.env
dotenv.config({ path: path.join(REPO_ROOT, ".env") });
dotenv.config({ path: path.join(SERVER_DIR, ".env") });

export type VideoProviderName = "replicate" | "comfyui";
export type ReplicateModelKey = "h3-lite" | "h3-highspeed" | "h3";
export type ReplicateResolution = "480P" | "768P" | "2K";
export type ComfyMode = "draft" | "final";

function resolveRepoPath(envVal: string | undefined, candidates: string[]): string {
  if (envVal && envVal.trim()) {
    const p = path.isAbsolute(envVal.trim())
      ? envVal.trim()
      : path.resolve(REPO_ROOT, envVal.trim());
    return p;
  }
  for (const rel of candidates) {
    const full = path.isAbsolute(rel) ? rel : path.resolve(REPO_ROOT, rel);
    if (fs.existsSync(full)) return full;
  }
  return path.resolve(REPO_ROOT, candidates[0]);
}

function parseBool(val: string | undefined, fallback: boolean): boolean {
  if (val === undefined || val === "") return fallback;
  return ["1", "true", "yes", "on"].includes(val.trim().toLowerCase());
}

const comfyRoot = process.env.COMFYUI_ROOT?.trim() || "E:\\ComfyUI_windows_portable\\ComfyUI";

const openaiApiKey = process.env.OPENAI_API_KEY?.trim() || "";
const openaiBaseUrl = (process.env.OPENAI_BASE_URL?.trim() || process.env.LLM_BASE_URL?.trim() || "").replace(/\/+$/, "");
const openaiModel = process.env.OPENAI_MODEL?.trim() || "";

const inferredLlmProvider =
  process.env.LLM_PROVIDER?.trim() ||
  (openaiApiKey || openaiBaseUrl || openaiModel ? "openai" : "google");

const inferredLlmModel =
  process.env.LLM_MODEL?.trim() ||
  (inferredLlmProvider === "openai" ? openaiModel || "gpt-4o-mini" : "gemini-2.5-flash");

export const config = {
  port: Number(process.env.PORT || 3001),
  repoRoot: REPO_ROOT,
  mediaOutDir: path.join(REPO_ROOT, "media", "web_outputs"),

  llm: {
    provider: inferredLlmProvider,
    model: inferredLlmModel,
    baseUrl: openaiBaseUrl,
    openaiApiKey,
  },

  video: {
    provider: (process.env.VIDEO_PROVIDER?.trim().toLowerCase() || "replicate") as VideoProviderName,
    replicate: {
      apiToken: process.env.REPLICATE_API_TOKEN?.trim() || "",
      model: (process.env.REPLICATE_MODEL?.trim() || "h3-lite") as ReplicateModelKey,
      resolution: (process.env.REPLICATE_RESOLUTION?.trim() || "480P") as ReplicateResolution,
    },
    comfyui: {
      url: (process.env.COMFYUI_URL?.trim() || "http://127.0.0.1:8188").replace(/\/+$/, ""),
      root: comfyRoot,
      inputDir: path.join(comfyRoot, "input"),
      outputDir: path.join(comfyRoot, "output"),
      mode: (process.env.COMFYUI_MODE?.trim().toLowerCase() === "final" ? "final" : "draft") as ComfyMode,
      seed: Number(process.env.COMFYUI_SEED || 20261201),
    },
  },

  postprocess: {
    enableOutro: parseBool(process.env.ENABLE_OUTRO, true),
    enableBgm: parseBool(process.env.ENABLE_BGM, true),
    outroClipPath: resolveRepoPath(process.env.OUTRO_CLIP_PATH, [
      "assets/rudolph_elves_outro_720p.mp4",
      "deploy/postprocess_assets/rudolph_elves_outro_720p.mp4",
    ]),
    bgmFilePath: resolveRepoPath(process.env.BGM_FILE_PATH, [
      "media/bgm_christmas.wav",
      "deploy/postprocess_assets/bgm_christmas.wav",
    ]),
  },

  assets: {
    santaPortraitPath: resolveRepoPath(process.env.SANTA_PORTRAIT_PATH, [
      "deploy/comfy_inputs/santa_portrait.png",
      path.join(comfyRoot, "input", "santa_portrait.png"),
      "refs/theatrical/santa.jpg",
    ]),
    santaVoicePath: resolveRepoPath(process.env.SANTA_VOICE_PATH, [
      "assets/santa_voice_ref.mp3",
    ]),
    santaRefVideoPath: resolveRepoPath(process.env.SANTA_REF_VIDEO_PATH, [
      "deploy/comfy_inputs/santa_ref_6s.mp4",
      path.join(comfyRoot, "input", "santa_ref_6s.mp4"),
      "media/beat1_greeting.mp4",
    ]),
  },
} as const;
