import { Play, Sparkles, X } from "lucide-react";
import { useEffect } from "react";
import { trackSampleVideoClick, trackViewContent } from "../lib/analytics";
import type { SantaSceneId } from "../types";

export interface SampleVideoPreview {
  videoId: SantaSceneId;
  source: "chat_starter" | "scene_picker";
  title: string;
  videoUrl: string;
  posterUrl: string;
  prompt?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface SampleVideoModalProps {
  preview: SampleVideoPreview | null;
  onClose: () => void;
}

export function SampleVideoModal({ preview, onClose }: SampleVideoModalProps) {
  useEffect(() => {
    if (!preview) return;
    trackSampleVideoClick(preview.videoId, preview.source);
    trackViewContent({
      contentName: `Sample Video: ${preview.title}`,
      contentCategory: "sample_video",
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [preview, onClose]);

  if (!preview) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${preview.title} sample video`}
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/15 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-3 dark:border-white/10">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Play className="h-3.5 w-3.5 fill-current" />
            </span>
            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {preview.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video preview"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col overflow-y-auto p-4">
          <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-xl bg-black shadow-lg ring-1 ring-white/10">
            <video
              key={preview.videoUrl}
              src={preview.videoUrl}
              poster={preview.posterUrl}
              controls
              autoPlay
              preload="metadata"
              playsInline
              className="aspect-[9/16] max-h-[60vh] w-full bg-black object-contain"
            />
          </div>

          {preview.prompt && (
            <div className="mt-3.5 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.04]">
              <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Sample Prompt
              </p>
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                &ldquo;{preview.prompt}&rdquo;
              </p>
            </div>
          )}

          {preview.actionLabel && preview.onAction && (
            <button
              type="button"
              onClick={() => {
                preview.onAction?.();
                onClose();
              }}
              className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-rose-500"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{preview.actionLabel}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
