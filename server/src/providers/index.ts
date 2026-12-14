import { config, type VideoProviderName } from "../config.js";
import { ComfyUIVideoProvider } from "./comfyui.js";
import { MiniMaxVideoProvider } from "./minimax.js";
import { ReplicateVideoProvider } from "./replicate.js";
import type { VideoProvider } from "./types.js";

/**
 * Extensible video provider registry.
 * To add a new provider later (e.g. fal, gemini-omni, runway):
 *   1. Implement VideoProvider in server/src/providers/<name>.ts
 *   2. Register it in PROVIDER_FACTORIES below
 *   3. Set VIDEO_PROVIDER=<name> in .env
 */
const PROVIDER_FACTORIES: Record<string, () => VideoProvider> = {
  minimax: () => new MiniMaxVideoProvider(),
  metaso: () => new MiniMaxVideoProvider(),
  replicate: () => new ReplicateVideoProvider(),
  comfyui: () => new ComfyUIVideoProvider(),
  comfy: () => new ComfyUIVideoProvider(),
};

export function getVideoProvider(name: VideoProviderName | string = config.video.provider): VideoProvider {
  const key = name.trim().toLowerCase();
  const factory = PROVIDER_FACTORIES[key];
  if (!factory) {
    throw new Error(
      `Unknown VIDEO_PROVIDER="${name}". Supported providers: ${Object.keys(PROVIDER_FACTORIES).join(", ")}`,
    );
  }
  return factory();
}

export function listVideoProviders(): string[] {
  return ["minimax", "replicate", "comfyui"];
}
