import { Film, Gift, LogIn, LogOut, Menu, Moon, Sparkles, Sun, UserCheck, Wallet } from "lucide-react";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { formatCents, useCreditsStore } from "../store/useCreditsStore";
import { useUiStore } from "../store/useUiStore";

export function Header() {
  const durationMode = useChatStore((s) => s.durationMode);
  const serverConfig = useChatStore((s) => s.serverConfig);

  const authEnabled = useAuthStore((s) => s.enabled);
  const authInitialized = useAuthStore((s) => s.initialized);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const email = useAuthStore((s) => s.email);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);
  const signOut = useAuthStore((s) => s.signOut);

  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const mobileDrawerOpen = useUiStore((s) => s.mobileDrawerOpen);
  const setMobileDrawerOpen = useUiStore((s) => s.setMobileDrawerOpen);

  const balanceCents = useCreditsStore((s) => s.balanceCents);
  const pricing = useCreditsStore((s) => s.pricing);
  const openCreditsModal = useCreditsStore((s) => s.openCreditsModal);

  const isWelcomeGift =
    isAnonymous && pricing.welcomeCreditCents > 0 && balanceCents === pricing.welcomeCreditCents;

  return (
    <header className="z-20 shrink-0 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-white/10 dark:bg-slate-950/85">
      <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Desktop sidebar toggle */}
          <button
            type="button"
            onClick={toggleSidebar}
            title="Toggle sidebar"
            aria-label="Toggle sidebar"
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 md:inline-flex dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Mobile drawer toggle */}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(!mobileDrawerOpen)}
            title="Open menu"
            aria-label="Open menu"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 md:hidden dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full border border-amber-500/40 bg-red-950 shadow-sm">
            <img
              src="/api/santa-avatar"
              alt="Santa Claus"
              className="h-full w-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
            <span className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center text-sm">
              🎅
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900 sm:text-base dark:text-white">
                <span className="sm:hidden">MeetSanta</span>
                <span className="hidden sm:inline">Santa&apos;s Video Workshop</span>
              </h1>
              <Sparkles className="hidden h-4 w-4 shrink-0 text-amber-500 sm:block dark:text-amber-400" />
            </div>
            <p className="hidden truncate text-[11px] text-slate-500 sm:block dark:text-slate-400">
              {serverConfig
                ? `${serverConfig.video.displayName} · ${serverConfig.llm.model}`
                : "Personalized North Pole Video Messages"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div
            className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 sm:inline-flex dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
            title={`This chat is set to ${durationMode} video length`}
          >
            <Film className="h-3.5 w-3.5 text-red-600 dark:text-amber-400" />
            <span>{durationMode}</span>
          </div>

          <button
            type="button"
            onClick={() => openCreditsModal(null)}
            title={
              isWelcomeGift
                ? "Free welcome gift credit — click to view pricing or redeem a coupon"
                : "Workshop credits — click to redeem a coupon or view pricing"
            }
            className={
              isWelcomeGift
                ? "inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25"
                : "inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25"
            }
          >
            {isWelcomeGift ? (
              <>
                <Gift className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{formatCents(balanceCents)} Free</span>
              </>
            ) : (
              <>
                <Wallet className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span className="font-mono">{formatCents(balanceCents)}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            {theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          {authEnabled && authInitialized && (
            isAnonymous ? (
              <button
                type="button"
                onClick={() => openUpgradeModal(null)}
                title="Sign in with email or Google"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-200 hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign in</span>
              </button>
            ) : (
              <div className="flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 py-1 pl-2.5 pr-1 text-xs text-emerald-700 dark:border-emerald-400/25 dark:text-emerald-200">
                <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden max-w-[140px] truncate sm:inline" title={email ?? undefined}>
                  {email}
                </span>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="rounded-full p-1 text-emerald-700/80 transition hover:bg-emerald-500/15 hover:text-emerald-950 dark:text-emerald-200/80 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </header>
  );
}
