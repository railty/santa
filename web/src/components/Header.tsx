import { Film, LogIn, LogOut, RotateCcw, Sparkles, UserCheck } from "lucide-react";
import { useState } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { MyVideosModal } from "./MyVideosModal";

export function Header() {
  const durationMode = useChatStore((s) => s.durationMode);
  const setDurationMode = useChatStore((s) => s.setDurationMode);
  const serverConfig = useChatStore((s) => s.serverConfig);
  const resetChat = useChatStore((s) => s.resetChat);
  const activeJobId = useChatStore((s) => s.activeJobId);

  const authEnabled = useAuthStore((s) => s.enabled);
  const authInitialized = useAuthStore((s) => s.initialized);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const email = useAuthStore((s) => s.email);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);
  const signOut = useAuthStore((s) => s.signOut);
  const [videosOpen, setVideosOpen] = useState(false);

  return (
    <header className="sticky top-0 z-10 border-b border-white/10 bg-slate-950/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="relative h-10 w-10 overflow-hidden rounded-full border border-amber-400/40 bg-red-950 shadow-md shadow-red-950/50">
            <img
              src="/api/santa-avatar"
              alt="Santa Claus"
              className="h-full w-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-lg -z-10">
              🎅
            </span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-white">
                Santa&apos;s Video Workshop
              </h1>
              <Sparkles className="h-4 w-4 text-amber-400" />
            </div>
            <p className="text-xs text-slate-400">
              {serverConfig
                ? `${serverConfig.video.displayName} · ${serverConfig.llm.model}`
                : "Personalized North Pole Video Messages"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center rounded-full border border-white/10 bg-white/5 p-0.5 text-xs"
            title="Santa video duration"
          >
            {(["15s", "30s"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                disabled={Boolean(activeJobId)}
                onClick={() => setDurationMode(mode)}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  durationMode === mode
                    ? "bg-red-600 text-white shadow-sm"
                    : "text-slate-300 hover:text-white"
                } disabled:opacity-50`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={resetChat}
            disabled={Boolean(activeJobId)}
            title="Start new conversation"
            className="rounded-full border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          {authEnabled && authInitialized && (
            isAnonymous ? (
              <button
                type="button"
                onClick={() => openUpgradeModal(null)}
                title="Sign in with email or Google"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 hover:text-white"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign in</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setVideosOpen(true)}
                  title="View my Santa videos"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 hover:text-white"
                >
                  <Film className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">My Videos</span>
                </button>
                <div className="flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 py-1 pl-2.5 pr-1 text-xs text-emerald-200">
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="hidden max-w-[140px] truncate sm:inline" title={email ?? undefined}>
                    {email}
                  </span>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    title="Sign out"
                    className="rounded-full p-1 text-emerald-200/80 transition hover:bg-white/10 hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            )
          )}
        </div>
      </div>
      <MyVideosModal open={videosOpen} onClose={() => setVideosOpen(false)} />
    </header>
  );
}
