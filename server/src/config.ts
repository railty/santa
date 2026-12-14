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

export type VideoProviderName = "minimax" | "replicate" | "comfyui";
export type QueueTargetProvider = "any" | VideoProviderName;
export type ReplicateModelKey = "h3-lite" | "h3-highspeed" | "h3";
export type ReplicateResolution = "480P" | "768P" | "2K";
export type MiniMaxResolution = "480P" | "768P" | "2K";
export type MiniMaxUploadMode = "auto" | "files_api" | "r2";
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

const supabaseUrl = process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim() || "";
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

const r2AccountId = process.env.R2_ACCOUNT_ID?.trim() || "";
const r2AccessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || "";
const r2SecretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
const r2Bucket = process.env.R2_BUCKET?.trim() || "";
const r2PublicBaseUrl = (process.env.R2_PUBLIC_BASE_URL?.trim() || "").replace(/\/+$/, "");

const doggyUsername = process.env.DOGGY_EMAIL_USERNAME?.trim() || "";
const doggyApiKey = process.env.DOGGY_EMAIL_API_KEY?.trim() || "";
const doggyBaseUrl = (
  process.env.DOGGY_EMAIL_BASE_URL?.trim() || "https://mail.doggy.email/api/mail/programmatic"
).replace(/\/+$/, "");

const appBaseUrl = (process.env.APP_BASE_URL?.trim() || "http://localhost:5173").replace(/\/+$/, "");
const supabaseQueueEnabled = Boolean(supabaseUrl && supabaseServiceRoleKey);

export const config = {
  port: Number(process.env.PORT || 3001),
  appBaseUrl,
  repoRoot: REPO_ROOT,
  mediaOutDir: path.join(REPO_ROOT, "media", "web_outputs"),
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(/[,;\s]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean),

  supabase: {
    url: supabaseUrl,
    serviceRoleKey: supabaseServiceRoleKey,
    enabled: supabaseQueueEnabled,
  },

  queue: {
    mode: (supabaseQueueEnabled ? "supabase" : "memory") as "supabase" | "memory",
    /** Default target provider saved on queued jobs ('any' | 'minimax' | 'comfyui' | 'replicate') */
    targetProvider: (process.env.JOB_TARGET_PROVIDER?.trim().toLowerCase() || "any") as QueueTargetProvider,
    /**
     * When true, the Express server also runs an in-process worker loop.
     * Set RUN_INLINE_WORKER=false on a hosted server when using a separate local GPU worker (Option B).
     */
    runInlineWorker: parseBool(process.env.RUN_INLINE_WORKER, !supabaseQueueEnabled),
    pollIntervalMs: Number(process.env.WORKER_POLL_INTERVAL_MS || 5000),
  },

  r2: {
    enabled: Boolean(r2AccountId && r2AccessKeyId && r2SecretAccessKey && r2Bucket),
    accountId: r2AccountId,
    accessKeyId: r2AccessKeyId,
    secretAccessKey: r2SecretAccessKey,
    bucket: r2Bucket,
    publicBaseUrl: r2PublicBaseUrl,
  },

  email: {
    enabled: Boolean(doggyUsername && doggyApiKey),
    username: doggyUsername,
    apiKey: doggyApiKey,
    baseUrl: doggyBaseUrl,
  },

  llm: {
    provider: inferredLlmProvider,
    model: inferredLlmModel,
    baseUrl: openaiBaseUrl,
    openaiApiKey,
  },

  video: {
    provider: (process.env.VIDEO_PROVIDER?.trim().toLowerCase() || "replicate") as VideoProviderName,
    enableMrsClausCameo: parseBool(process.env.ENABLE_MRS_CLAUS_CAMEO, true),
    minimax: {
      apiKey: process.env.MINIMAX_API_KEY?.trim() || "",
      baseUrl: (process.env.MINIMAX_API_BASE_URL?.trim() || "https://api.minimax.io").replace(/\/+$/, ""),
      model: process.env.MINIMAX_MODEL?.trim() || "MiniMax-H3",
      resolution: (process.env.MINIMAX_RESOLUTION?.trim() || "768P") as MiniMaxResolution,
      uploadMode: ((process.env.MINIMAX_UPLOAD_MODE?.trim().toLowerCase() || "auto") as MiniMaxUploadMode),
      pollIntervalMs: Number(process.env.MINIMAX_POLL_INTERVAL_MS || 8000),
      timeoutMs: Number(process.env.MINIMAX_TIMEOUT_MS || 900000),
    },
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
    mrsClausPortraitPath: resolveRepoPath(process.env.MRS_CLAUS_PORTRAIT_PATH, [
      "deploy/cast_refs/mrs_claus.jpg",
      "refs/theatrical/mrs_claus.jpg",
      path.join(comfyRoot, "input", "mrs_claus.jpg"),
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
