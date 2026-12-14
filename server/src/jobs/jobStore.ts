import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import type { SantaSceneId } from "../scenes.js";

export type JobStatus = "queued" | "running" | "completed" | "failed";

export interface VideoJob {
  id: string;
  childName: string;
  durationMode: "15s" | "30s";
  sceneId?: SantaSceneId;
  provider: string;
  status: JobStatus;
  stage: string;
  progress: number; // 0..100
  createdAt: string;
  updatedAt: string;
  videoUrl?: string;
  durationSec?: number;
  error?: string;
}

/**
 * Lightweight in-memory job store with EventEmitter for SSE progress streaming.
 * Designed so it can later be replaced by a persistent queue (e.g. BullMQ / SQLite)
 * without changing the HTTP / SSE API contract.
 */
class JobStore extends EventEmitter {
  private jobs = new Map<string, VideoJob>();

  create(params: {
    childName: string;
    durationMode: "15s" | "30s";
    sceneId?: SantaSceneId;
    provider: string;
  }): VideoJob {
    const now = new Date().toISOString();
    const job: VideoJob = {
      id: crypto.randomUUID(),
      childName: params.childName,
      durationMode: params.durationMode,
      sceneId: params.sceneId,
      provider: params.provider,
      status: "queued",
      stage: "Preparing Santa's workshop...",
      progress: 5,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.id, job);
    return job;
  }

  get(id: string): VideoJob | undefined {
    return this.jobs.get(id);
  }

  list(): VideoJob[] {
    return Array.from(this.jobs.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  update(id: string, patch: Partial<Omit<VideoJob, "id" | "createdAt">>): VideoJob | undefined {
    const existing = this.jobs.get(id);
    if (!existing) return undefined;
    const updated: VideoJob = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(id, updated);
    this.emit(`job:${id}`, updated);
    return updated;
  }
}

export const jobStore = new JobStore();
