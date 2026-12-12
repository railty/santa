import { AlertCircle, Check, Copy, Download, ExternalLink, Film, Loader2, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuthStore } from "../store/useAuthStore";
import type { VideoJob } from "../types";

interface JobCardProps {
  job: VideoJob;
}

export function JobCard({ job }: JobCardProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copied, setCopied] = useState(false);
  const userEmail = useAuthStore((s) => s.email);

  const watchPath = `/video/${job.id}`;
  const watchUrl = typeof window !== "undefined" ? `${window.location.origin}${watchPath}` : watchPath;

  const handleCopyWatchLink = async () => {
    try {
      await navigator.clipboard.writeText(watchUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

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
      <div className="mt-3 rounded-xl border border-red-500/30 bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
        <div className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Video Generation Failed</span>
        </div>
        <p className="mt-1.5 text-xs text-red-700/80 dark:text-red-200/80">{job.error || "Unknown error"}</p>
      </div>
    );
  }

  if (job.status === "completed" && job.videoUrl) {
    return (
      <div className="mt-3 overflow-hidden rounded-2xl border border-emerald-500/30 bg-slate-50 p-3 dark:border-emerald-400/25 dark:bg-slate-900/90">
        <div className="mx-auto max-w-[300px] overflow-hidden rounded-xl bg-black shadow-xl">
          <video
            src={job.videoUrl}
            controls
            playsInline
            className="aspect-[9/16] w-full bg-black object-contain"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Film className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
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
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-slate-900/90">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{job.stage}</span>
        </div>
        <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{elapsedLabel}</span>
      </div>

      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-red-500 via-amber-400 to-emerald-400 transition-all duration-500"
          style={{ width: `${Math.max(8, job.progress)}%` }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>Backend: {job.provider}</span>
        <span>{job.progress}%</span>
      </div>

      {userEmail && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100">
          <div className="flex items-center gap-2">
            <Mail className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
            <span>
              We&apos;ll email <strong className="font-semibold">{userEmail}</strong> when it&apos;s
              ready — feel free to close this tab.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={watchPath}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-200"
            >
              <ExternalLink className="h-3 w-3" />
              Watch link
            </a>
            <button
              type="button"
              onClick={() => void handleCopyWatchLink()}
              className="inline-flex items-center gap-1 rounded-md bg-amber-200/60 px-2 py-0.5 text-[11px] text-amber-900 hover:bg-amber-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
