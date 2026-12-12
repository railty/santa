import { AlertCircle, Download, Film, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { VideoJob } from "../types";

interface JobCardProps {
  job: VideoJob;
}

export function JobCard({ job }: JobCardProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (job.status === "completed" || job.status === "failed") return;
    const startMs = new Date(job.createdAt).getTime();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [job.createdAt, job.status]);

  if (job.status === "failed") {
    return (
      <div className="mt-3 rounded-xl border border-red-500/30 bg-red-950/40 p-4 text-sm text-red-200">
        <div className="flex items-center gap-2 font-semibold text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Video Generation Failed</span>
        </div>
        <p className="mt-1.5 text-xs text-red-200/80">{job.error || "Unknown error"}</p>
      </div>
    );
  }

  if (job.status === "completed" && job.videoUrl) {
    return (
      <div className="mt-3 overflow-hidden rounded-2xl border border-emerald-400/25 bg-slate-900/90 p-3">
        <div className="mx-auto max-w-[300px] overflow-hidden rounded-xl bg-black shadow-xl">
          <video
            src={job.videoUrl}
            controls
            playsInline
            className="aspect-[9/16] w-full bg-black object-contain"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Film className="h-4 w-4 text-emerald-400" />
            <span>
              {job.childName} · {job.durationSec ? `${job.durationSec}s` : job.durationMode} ·{" "}
              {job.provider}
            </span>
          </div>
          <a
            href={job.videoUrl}
            download={`santa_for_${job.childName.toLowerCase()}.mp4`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
          >
            <Download className="h-3.5 w-3.5" />
            Download MP4
          </a>
        </div>
      </div>
    );
  }

  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const elapsedLabel = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-slate-900/90 p-4">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-amber-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{job.stage}</span>
        </div>
        <span className="shrink-0 tabular-nums text-slate-400">{elapsedLabel}</span>
      </div>

      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-red-500 via-amber-400 to-emerald-400 transition-all duration-500"
          style={{ width: `${Math.max(8, job.progress)}%` }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
        <span>Backend: {job.provider}</span>
        <span>{job.progress}%</span>
      </div>
    </div>
  );
}
