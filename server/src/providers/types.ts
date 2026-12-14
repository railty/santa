import type { SantaSceneId } from "../scenes.js";

export interface VideoGenerationInput {
  jobId: string;
  childName: string;
  lines: string[];
  durationMode: "15s" | "30s";
  sceneId?: SantaSceneId;
  workDir: string;
  onProgress: (stage: string, progress: number) => void;
}

export interface VideoGenerationResult {
  rawVideoPath: string;
}

export interface VideoProvider {
  readonly name: string;
  readonly displayName: string;
  generate(input: VideoGenerationInput): Promise<VideoGenerationResult>;
}
