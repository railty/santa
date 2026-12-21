import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Film,
  Mail,
  MessageSquarePlus,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { useUiStore } from "../store/useUiStore";
import type { VideoJob } from "../types";

interface JobCardProps {
  job: VideoJob;
}

export function JobCard({ job }: JobCardProps) {
  const [copied, setCopied] = useState(false);
  const userEmail = useAuthStore((s) => s.email);
  const resetChat = useChatStore((s) => s.resetChat);
  const selectVideo = useUiStore((s) => s.selectVideo);
  const setActiveSection = useUiStore((s) => s.setActiveSection);

  const watchPath = `/video/${job.id}`;
  const watchUrl =
    typeof window !== "undefined" ? `${window.location.origin}${watchPath}` : watchPath;

  const handleCopyWatchLink = async () => {
    try {
      await navigator.clipboard.writeText(watchUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  if (job.status === "failed") {
    return (
      <div className="mt-3 rounded-xl border border-red-500/30 bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
        <div className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Video Generation Failed</span>
        </div>
        <p className="mt-1.5 text-xs text-red-700/80 dark:text-red-200/80">
          {job.error || "Unknown error"}
        </p>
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
            preload="metadata"
            playsInline
            className="aspect-[9/16] w-full bg-black object-contain"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Film className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>
              {job.childName} · {job.durationSec ? `${job.durationSec}s` : job.durationMode}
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

  const isRunning = job.status === "running";

  return (
    <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-50/50 p-4 dark:border-amber-400/20 dark:bg-slate-900/90">
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400">
          {isRunning ? (
            <Sparkles className="h-4 w-4" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {isRunning
              ? "Santa's workshop is filming your video!"
              : "Your video is in the queue — we're working on it!"}
          </p>

          {userEmail ? (
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
              <span>
                We&apos;ve sent a confirmation email to{" "}
                <strong className="font-semibold text-slate-800 dark:text-slate-100">
                  {userEmail}
                </strong>{" "}
                and will email you again as soon as it&apos;s ready to watch and download.
              </span>
            </p>
          ) : (
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              We&apos;ll have Santa&apos;s {job.durationMode} video for {job.childName} ready in
              your Videos tab soon.
            </p>
          )}

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Feel free to continue chatting here, start a new chat, or close this tab.
          </p>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-3 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              selectVideo(job.id, { syncUrl: false });
              setActiveSection("videos");
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/10"
          >
            <Film className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            <span>View in Videos</span>
          </button>

          <button
            type="button"
            onClick={() => resetChat()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/10"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
            <span>Start a New Chat</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={watchPath}
            className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-200"
          >
            <ExternalLink className="h-3 w-3" />
            Watch link
          </a>
          <button
            type="button"
            onClick={() => void handleCopyWatchLink()}
            className="inline-flex items-center gap-1 rounded-md bg-amber-200/60 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-200 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
          >
            {copied ? (
              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
    </div>
  );
}
