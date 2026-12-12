import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Film,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchMyJobs } from "../api/client";
import type { VideoJob } from "../types";

interface MyVideosModalProps {
  open: boolean;
  onClose: () => void;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function MyVideosModal({ open, onClose }: MyVideosModalProps) {
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchMyJobs();
      setJobs(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load videos");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadJobs();
    }
  }, [open, loadJobs]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-videos-title"
    >
      <div className="relative flex max-h-[82vh] w-full max-w-lg flex-col rounded-2xl border border-white/15 bg-slate-900 shadow-2xl shadow-black/60">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Film className="h-5 w-5 text-amber-400" />
            <h2 id="my-videos-title" className="text-base font-semibold text-white">
              My Santa Videos
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadJobs()}
              disabled={loading}
              title="Refresh"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {loading && jobs.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
              <span>Loading your videos...</span>
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/50 px-4 py-3 text-xs text-red-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          ) : jobs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No Santa videos yet. Chat with Santa to draft your first script!
            </div>
          ) : (
            <ul className="space-y-3">
              {jobs.map((job) => (
                <li
                  key={job.id}
                  className="rounded-xl border border-white/10 bg-slate-950/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">{job.childName}</span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-slate-300">
                          {job.durationMode}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">{formatDate(job.createdAt)}</p>
                    </div>

                    {job.status === "completed" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Ready
                      </span>
                    ) : job.status === "failed" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-medium text-red-300">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Failed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                        <Clock className="h-3.5 w-3.5" />
                        {job.status === "queued" ? "Queued" : `${job.progress}%`}
                      </span>
                    )}
                  </div>

                  {job.status !== "completed" && (
                    <p className="mt-2 text-xs text-slate-300">
                      {job.status === "failed" ? job.error || "Generation failed" : job.stage}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <a
                      href={`/video/${job.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {job.status === "completed" ? "Watch" : "View Status"}
                    </a>
                    {job.status === "completed" && job.videoUrl && (
                      <a
                        href={job.videoUrl}
                        download={`santa_for_${job.childName.toLowerCase()}.mp4`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download MP4
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
