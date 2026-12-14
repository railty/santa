import { create } from "zustand";
import { fetchMyJobs } from "../api/client";
import type { VideoJob } from "../types";
import { useUiStore } from "./useUiStore";

interface VideosState {
  jobs: VideoJob[];
  loading: boolean;
  error: string | null;
  hasLoaded: boolean;

  loadJobs: () => Promise<void>;
  upsertJob: (job: VideoJob) => void;
  clearJobs: () => void;
}

export const useVideosStore = create<VideosState>((set, get) => ({
  jobs: [],
  loading: false,
  error: null,
  hasLoaded: false,

  loadJobs: async () => {
    set({ loading: true, error: null });
    try {
      const list = await fetchMyJobs();
      set({ jobs: list, loading: false, hasLoaded: true });

      const ui = useUiStore.getState();
      const stillExists = list.some((j) => j.id === ui.selectedVideoId);
      if ((!ui.selectedVideoId || !stillExists) && list.length > 0) {
        ui.selectVideo(list[0].id, { replace: true });
      } else if (list.length === 0) {
        ui.selectVideo(null, { replace: true });
      }
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Failed to load videos",
      });
    }
  },

  upsertJob: (job) => {
    const existing = get().jobs;
    const idx = existing.findIndex((j) => j.id === job.id);
    if (idx === -1) {
      set({ jobs: [job, ...existing] });
    } else {
      const next = [...existing];
      next[idx] = job;
      set({ jobs: next });
    }
  },

  clearJobs: () => {
    set({ jobs: [], loading: false, error: null, hasLoaded: false });
    useUiStore.getState().selectVideo(null, { replace: true });
  },
}));
