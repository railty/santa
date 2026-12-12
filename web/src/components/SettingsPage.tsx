import {
  Check,
  Copy,
  Film,
  Info,
  LifeBuoy,
  LogIn,
  LogOut,
  Moon,
  Palette,
  Settings,
  Sun,
  Type,
  UserCheck,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { useUiStore, type FontSizeMode, type ThemeMode } from "../store/useUiStore";

const FONT_SIZE_OPTIONS: Array<{
  id: FontSizeMode;
  label: string;
  hint: string;
}> = [
  { id: "small", label: "Small", hint: "Compact" },
  { id: "middle", label: "Middle", hint: "Default" },
  { id: "large", label: "Large", hint: "Comfortable" },
];

export function SettingsPage() {
  const [copiedUserId, setCopiedUserId] = useState(false);

  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const fontSize = useUiStore((s) => s.fontSize);
  const setFontSize = useUiStore((s) => s.setFontSize);
  const defaultDurationMode = useUiStore((s) => s.defaultDurationMode);
  const setDefaultDurationMode = useUiStore((s) => s.setDefaultDurationMode);
  const openSupportModal = useUiStore((s) => s.openSupportModal);

  const setChatDurationMode = useChatStore((s) => s.setDurationMode);
  const serverConfig = useChatStore((s) => s.serverConfig);

  const authEnabled = useAuthStore((s) => s.enabled);
  const authInitialized = useAuthStore((s) => s.initialized);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const email = useAuthStore((s) => s.email);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);
  const signOut = useAuthStore((s) => s.signOut);

  const handleCopyUserId = async () => {
    if (!userId) return;
    try {
      await navigator.clipboard.writeText(userId);
      setCopiedUserId(true);
      window.setTimeout(() => setCopiedUserId(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/12 text-red-600 dark:bg-red-500/20 dark:text-red-300">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Settings</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customize your workshop appearance, defaults, and account.
            </p>
          </div>
        </div>

        {/* Appearance */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-white/[0.04]">
          <div className="mb-4 flex items-center gap-2">
            <Palette className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Appearance</h3>
          </div>

          <div className="space-y-5">
            {/* Theme */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">Theme</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Switch between dark and light workshop modes.
                </p>
              </div>
              <div className="inline-flex self-start rounded-xl border border-slate-200 bg-slate-100 p-1 sm:self-auto dark:border-white/10 dark:bg-slate-900/80">
                {(
                  [
                    { id: "dark" as ThemeMode, label: "Dark", icon: Moon },
                    { id: "light" as ThemeMode, label: "Light", icon: Sun },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTheme(id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-red-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <hr className="border-slate-200/80 dark:border-white/10" />

            {/* Font Size */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-1.5">
                  <Type className="h-3.5 w-3.5 text-slate-400" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                    Font Size
                  </p>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Adjust text scale across chats, scripts, and menus.
                </p>
              </div>

              <div className="inline-flex self-start rounded-xl border border-slate-200 bg-slate-100 p-1 sm:self-auto dark:border-white/10 dark:bg-slate-900/80">
                {FONT_SIZE_OPTIONS.map((opt) => {
                  const active = fontSize === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFontSize(opt.id)}
                      title={`${opt.label} (${opt.hint})`}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-red-600 text-white shadow-xs"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Video Defaults */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-white/[0.04]">
          <div className="mb-4 flex items-center gap-2">
            <Film className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Video Defaults
            </h3>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                Default Video Duration
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Used for initial empty chats. You can start a 15s or 30s video anytime from the sidebar.
              </p>
            </div>
            <div className="inline-flex self-start rounded-xl border border-slate-200 bg-slate-100 p-1 sm:self-auto dark:border-white/10 dark:bg-slate-900/80">
              {(["15s", "30s"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setDefaultDurationMode(mode);
                    setChatDurationMode(mode);
                  }}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                    defaultDurationMode === mode
                      ? "bg-red-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Account */}
        {authEnabled && authInitialized && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-white/[0.04]">
            <div className="mb-4 flex items-center gap-2">
              {isAnonymous ? (
                <UserRound className="h-4 w-4 text-red-600 dark:text-amber-400" />
              ) : (
                <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              )}
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Account</h3>
            </div>

            <div className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                    {isAnonymous ? "Guest Session" : email}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isAnonymous
                      ? "Your chats are saved to this guest session. Sign in to generate videos and sync across devices."
                      : "Signed in — your chats and Santa videos stay synced to your account."}
                  </p>
                </div>

                {isAnonymous ? (
                  <button
                    type="button"
                    onClick={() => openUpgradeModal(null)}
                    className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-500 sm:self-auto"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Sign in
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-200 sm:self-auto dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                )}
              </div>

              {userId && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-slate-950/60">
                  <div className="min-w-0">
                    <span className="text-slate-500 dark:text-slate-400">User ID: </span>
                    <code className="break-all font-mono text-[11px] text-slate-700 dark:text-slate-200">
                      {userId}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyUserId()}
                    title={copiedUserId ? "Copied!" : "Copy User ID"}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-white/10"
                  >
                    {copiedUserId ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Support & Feedback */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-white/[0.04]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-amber-400" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Support &amp; Feedback
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Found a bug or have an idea? Send us feedback with optional screenshots and track your requests.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={openSupportModal}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-500 sm:self-auto"
            >
              <LifeBuoy className="h-3.5 w-3.5" />
              Send Feedback
            </button>
          </div>
        </section>

        {/* About & Versions */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-white/10 dark:bg-white/[0.04]">
          <div className="mb-4 flex items-center gap-2">
            <Info className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">About</h3>
          </div>

          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-white/10 dark:bg-slate-950/60">
              <dt className="text-slate-500 dark:text-slate-400">Web Version</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                v{__APP_VERSION__}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-white/10 dark:bg-slate-950/60">
              <dt className="text-slate-500 dark:text-slate-400">Server Version</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                {serverConfig?.version ? `v${serverConfig.version}` : "Unavailable"}
              </dd>
            </div>

            {serverConfig && (
              <>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-white/10 dark:bg-slate-950/60">
                  <dt className="text-slate-500 dark:text-slate-400">Script Model</dt>
                  <dd className="mt-0.5 truncate font-medium text-slate-800 dark:text-slate-200">
                    {serverConfig.llm.model}
                  </dd>
                </div>

                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 dark:border-white/10 dark:bg-slate-950/60">
                  <dt className="text-slate-500 dark:text-slate-400">Video Pipeline</dt>
                  <dd className="mt-0.5 truncate font-medium text-slate-800 dark:text-slate-200">
                    {serverConfig.video.displayName}
                  </dd>
                </div>
              </>
            )}
          </dl>
        </section>
      </div>
    </main>
  );
}
