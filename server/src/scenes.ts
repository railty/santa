import fs from "node:fs";
import path from "node:path";
import { config, REPO_ROOT } from "./config.js";

export type SantaSceneId =
  | "fireplace_cabin"
  | "toy_workshop"
  | "reindeer_stable"
  | "cookie_kitchen"
  | "mailroom_globe"
  | "northern_lights";

export type SantaSceneSelection = SantaSceneId | "random";

export interface SantaSceneSpec {
  id: SantaSceneId;
  title: string;
  shortLabel: string;
  description: string;
  thumbnail: string;
  portraitFile: string;
  outroFile: string;
  cameo: {
    character: "mrs_claus" | "elf_1" | "elf_2" | "rudolph";
    refFile: string;
    beat15s: string;
    beat30s: string;
    beatComfy: string;
  };
  setting: {
    cameraAndRoom: string;
    santaAction15s: string;
    santaAction30sPart1: string;
    santaContinuation: string;
    comfyRoomShort: string;
    ambient: string;
    ambientEnding: string;
  };
}

interface ScenesFile {
  defaultSceneId: SantaSceneId;
  scenes: SantaSceneSpec[];
}

const SCENES_PATH = path.join(REPO_ROOT, "prompts", "scenes.json");

let cachedScenes: ScenesFile | null = null;

function loadScenesFile(): ScenesFile {
  if (!cachedScenes) {
    const raw = fs.readFileSync(SCENES_PATH, "utf-8");
    cachedScenes = JSON.parse(raw) as ScenesFile;
  }
  return cachedScenes;
}

export function listSantaScenes(): SantaSceneSpec[] {
  return loadScenesFile().scenes;
}

export function isValidSceneId(value: unknown): value is SantaSceneId {
  if (typeof value !== "string") return false;
  return loadScenesFile().scenes.some((s) => s.id === value);
}

/**
 * Resolves a requested sceneId ('random', undefined, or a specific SantaSceneId)
 * into a concrete SantaSceneId.
 */
export function resolveSceneId(requested?: string | null): SantaSceneId {
  const scenes = loadScenesFile().scenes;
  if (requested && isValidSceneId(requested)) {
    return requested;
  }
  if (!requested || requested === "random") {
    const idx = Math.floor(Math.random() * scenes.length);
    return scenes[idx]?.id ?? loadScenesFile().defaultSceneId;
  }
  return loadScenesFile().defaultSceneId;
}

export function getSantaScene(sceneId?: string | null): SantaSceneSpec {
  const data = loadScenesFile();
  const match = data.scenes.find((s) => s.id === sceneId);
  if (match) return match;
  return data.scenes.find((s) => s.id === data.defaultSceneId) ?? data.scenes[0];
}

export function resolveScenePortraitPath(scene: SantaSceneSpec): string {
  const candidates = [
    path.resolve(REPO_ROOT, scene.portraitFile),
    path.resolve(REPO_ROOT, "deploy", "scenes", `${scene.id}.png`),
    config.assets.santaPortraitPath,
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return config.assets.santaPortraitPath;
}

export function resolveSceneCameoPath(scene: SantaSceneSpec): string | null {
  if (!config.video.enableMrsClausCameo) return null;
  const charName = scene.cameo.character;
  const candidates = [
    path.resolve(REPO_ROOT, scene.cameo.refFile),
    path.resolve(REPO_ROOT, "deploy", "cast_refs", `${charName}.jpg`),
    path.resolve(REPO_ROOT, "refs", "theatrical", `${charName}.jpg`),
    charName === "mrs_claus" ? config.assets.mrsClausPortraitPath : "",
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function resolveSceneOutroPath(scene: SantaSceneSpec): string | null {
  const candidates = [
    path.resolve(REPO_ROOT, scene.outroFile),
    path.resolve(REPO_ROOT, "deploy", "postprocess_assets", "outros", `${scene.id}_outro.mp4`),
    config.postprocess.outroClipPath,
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}
