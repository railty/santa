import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Film,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { fetchJob, subscribeToJob } from "../api/client";
import type { VideoJob } from "../types";

interface VideoWatchPageProps {
  jobId: string;
}

export function VideoWatchPage({ jobId }: VideoWatchPageProps) {
  const [job, setJob] = useState<VideoJob | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    setLoading(true);
    setError(null);

    void fetchJob(jobId)
      .then((initial) => {
        if (!active) return;
        setJob(initial);
        setLoading(false);

        if (initial.status === "queued" || initial.status === "running") {
          unsubscribe = subscribeToJob(jobId, (updated) => {
            if (!active) return;
            setJob(updated);
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not find this Santa video.");
        setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [jobId]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-white/10 bg-slate-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <a
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-300 transition hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Santa&apos;s Video Workshop</span>
          </a>
          <Sparkles className="h-4 w-4 text-amber-400" />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-10">
        {loading ? (
          <div className="flex flex-col items-center gap-3 text-slate-300">
            <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
            <p className="text-sm">Checking the North Pole Workshop...</p>
          </div>
        ) : error || !job ? (
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-red-950/40 p-6 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-red-400" />
            <h1 className="mt-3 text-lg font-semibold text-white">Video not found</h1>
            <p className="mt-1.5 text-sm text-red-200/80">
              {error || "This link may be invalid or expired."}
            </p>
            <a
              href="/"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500"
            >
              Create a Santa Video
            </a>
          </div>
        ) : job.status === "completed" && job.videoUrl ? (
          <div className="w-full max-w-md rounded-2xl border border-emerald-400/25 bg-slate-900/90 p-5 shadow-2xl">
            <div className="mb-4 text-center">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300">
                <Film className="h-3.5 w-3.5" />
                <span>Ready from the North Pole</span>
              </div>
              <h1 className="mt-2.5 text-xl font-bold text-white">
                Santa&apos;s Video for {job.childName}
              </h1>
            </div>

            <div className="mx-auto max-w-[320px] overflow-hidden rounded-xl bg-black shadow-xl">
              <video
                src={job.videoUrl}
                controls
                playsInline
                className="aspect-[9/16] w-full bg-black object-contain"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <a
                href={job.videoUrl}
                download={`santa_for_${job.childName.toLowerCase()}.mp4`}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
              >
                <Download className="h-4 w-4" />
                Download MP4
              </a>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/10 hover:text-white"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                {copied ? "Link Copied" : "Copy Share Link"}
              </button>
            </div>

            <div className="mt-5 border-t border-white/10 pt-4 text-center">
              <a
                href="/"
                className="text-xs text-slate-400 underline-offset-4 transition hover:text-amber-300 hover:underline"
              >
                Make another personalized Santa video
              </a>
            </div>
          </div>
        ) : job.status === "failed" ? (
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-red-950/40 p-6 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-red-400" />
            <h1 className="mt-3 text-lg font-semibold text-white">
              Santa&apos;s camera hit a snag
            </h1>
            <p className="mt-1.5 text-sm text-red-200/80">
              {job.error || "Video generation failed. Please try again."}
            </p>
            <a
              href="/"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500"
            >
              Try Again
            </a>
          </div>
        ) : (
          <div className="w-full max-w-md rounded-2xl border border-amber-400/25 bg-slate-900/90 p-6 text-center shadow-2xl">
            <Loader2 className="mx-auto h-9 w-9 animate-spin text-amber-400" />
            <h1 className="mt-3 text-xl font-bold text-white">
              Filming {job.childName}&apos;s Santa Video
            </h1>
            <p className="mt-2 text-sm text-slate-300">{job.stage}</p>

            <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-red-500 via-amber-400 to-emerald-400 transition-all duration-500"
                style={{ width: `${Math.max(8, job.progress)}%` }}
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
              <span className="capitalize">{job.status}</span>
              <span>{job.progress}%</span>
            </div>

            <p className="mt-5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs leading-relaxed text-slate-300">
              You don&apos;t need to keep this tab open — we&apos;ll email you a direct link as soon
              as Santa finishes filming.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
