import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  ListVideo,
  Loader2,
  LogIn,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { subscribeToJob } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUiStore } from "../store/useUiStore";
import { useVideosStore } from "../store/useVideosStore";

function formatDateTime(iso: string): string {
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

export function VideoDetailPane() {
  const authEnabled = useAuthStore((s) => s.enabled);
  const authInitialized = useAuthStore((s) => s.initialized);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);

  const selectedVideoId = useUiStore((s) => s.selectedVideoId);
  const setActiveSection = useUiStore((s) => s.setActiveSection);
  const setMobileDrawerOpen = useUiStore((s) => s.setMobileDrawerOpen);

  const jobs = useVideosStore((s) => s.jobs);
  const loading = useVideosStore((s) => s.loading);
  const upsertJob = useVideosStore((s) => s.upsertJob);

  const [copied, setCopied] = useState(false);

  const selectedJob = jobs.find((j) => j.id === selectedVideoId) ?? jobs[0] ?? null;

  // Keep live updates flowing if the selected video is currently queued or running
  useEffect(() => {
    if (!selectedJob) return;
    if (selectedJob.status !== "queued" && selectedJob.status !== "running") return;

    const unsubscribe = subscribeToJob(selectedJob.id, (updated) => {
      upsertJob(updated);
    });
    return () => unsubscribe();
  }, [selectedJob?.id, selectedJob?.status, upsertJob]);

  const needsSignIn = authEnabled && authInitialized && isAnonymous;

  const handleCopyLink = async (jobId: string) => {
    try {
      const url = `${window.location.origin}/video/${jobId}`;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (needsSignIn) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-slate-900/70">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-amber-500/15 dark:text-amber-400">
            <Film className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">
            Your Santa Video Library
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Sign in with email or Google to view, watch, and download all of your personalized Santa
            videos.
          </p>
          <button
            type="button"
            onClick={() => openUpgradeModal(null)}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md transition hover:from-red-500 hover:to-rose-500"
          >
            <LogIn className="h-4 w-4" />
            Sign in to view videos
          </button>
        </div>
      </div>
    );
  }

  if (loading && !selectedJob) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-slate-500 dark:text-slate-400">
        <Loader2 className="h-7 w-7 animate-spin text-amber-500 dark:text-amber-400" />
        <p className="text-sm">Loading your North Pole videos...</p>
      </div>
    );
  }

  if (!selectedJob) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-slate-900/70">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
            <Sparkles className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">
            No Santa videos yet
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Tell Santa about a child in chat to draft a personalized script and film your first
            North Pole video message.
          </p>
          <button
            type="button"
            onClick={() => setActiveSection("chats")}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md transition hover:from-red-500 hover:to-rose-500"
          >
            <MessageSquare className="h-4 w-4" />
            Go to Chat
          </button>
        </div>
      </div>
    );
  }

  const watchPath = `/video/${selectedJob.id}`;

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      {/* Mobile quick button to open video list drawer */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-white/70 px-4 py-2.5 md:hidden dark:border-white/10 dark:bg-slate-950/40">
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
        >
          <ListVideo className="h-3.5 w-3.5" />
          <span>All Videos ({jobs.length})</span>
        </button>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {selectedJob.durationMode}
        </span>
      </div>

      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-6 sm:py-10">
        {selectedJob.status === "completed" && selectedJob.videoUrl ? (
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-emerald-400/25 dark:bg-slate-900/90">
            <div className="mb-4 text-center">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <Film className="h-3.5 w-3.5" />
                <span>Ready from the North Pole</span>
              </div>
              <h2 className="mt-2.5 text-xl font-bold text-slate-900 dark:text-white">
                Santa&apos;s Video for {selectedJob.childName}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {formatDateTime(selectedJob.createdAt)} ·{" "}
                {selectedJob.durationSec ? `${selectedJob.durationSec}s` : selectedJob.durationMode} ·{" "}
                {selectedJob.provider}
              </p>
            </div>

            <div className="mx-auto max-w-[300px] overflow-hidden rounded-xl bg-black shadow-xl">
              <video
                key={selectedJob.id}
                src={selectedJob.videoUrl}
                controls
                playsInline
                className="aspect-[9/16] w-full bg-black object-contain"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <a
                href={selectedJob.videoUrl}
                download={`santa_for_${selectedJob.childName.toLowerCase()}.mp4`}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500"
              >
                <Download className="h-4 w-4" />
                Download MP4
              </a>
              <button
                type="button"
                onClick={() => void handleCopyLink(selectedJob.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copied ? "Copied" : "Share Link"}
              </button>
              <a
                href={watchPath}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white"
                title="Open standalone watch page"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          </div>
        ) : selectedJob.status === "failed" ? (
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-red-50 p-6 text-center dark:bg-red-950/40">
            <AlertCircle className="mx-auto h-8 w-8 text-red-500 dark:text-red-400" />
            <h2 className="mt-3 text-lg font-semibold text-slate-900 dark:text-white">
              Santa&apos;s camera hit a snag
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {selectedJob.childName} · {formatDateTime(selectedJob.createdAt)}
            </p>
            <p className="mt-3 text-sm text-red-700 dark:text-red-200/80">
              {selectedJob.error || "Video generation failed. Please try again."}
            </p>
            <button
              type="button"
              onClick={() => setActiveSection("chats")}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500"
            >
              <MessageSquare className="h-4 w-4" />
              Back to Chat
            </button>
          </div>
        ) : (
          <div className="w-full max-w-md rounded-2xl border border-amber-500/30 bg-white p-6 text-center shadow-xl dark:border-amber-400/25 dark:bg-slate-900/90">
            <Loader2 className="mx-auto h-9 w-9 animate-spin text-amber-500 dark:text-amber-400" />
            <h2 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">
              Filming {selectedJob.childName}&apos;s Santa Video
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">{selectedJob.stage}</p>

            <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-red-500 via-amber-400 to-emerald-400 transition-all duration-500"
                style={{ width: `${Math.max(8, selectedJob.progress)}%` }}
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="capitalize">{selectedJob.status}</span>
              <span>{selectedJob.progress}%</span>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink(selectedJob.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Link Copied" : "Copy Share Link"}
              </button>
              <a
                href={watchPath}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Watch Page
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
