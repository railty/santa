import { AlertTriangle, Loader2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef } from "react";
import { AuthUpgradeModal } from "./components/AuthUpgradeModal";
import { ChatInput } from "./components/ChatInput";
import { ChatMessage } from "./components/ChatMessage";
import { CreditsModal } from "./components/CreditsModal";
import { Header } from "./components/Header";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { NavRail } from "./components/NavRail";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar } from "./components/Sidebar";
import { SupportModal } from "./components/SupportModal";
import { VideoDetailPane } from "./components/VideoDetailPane";
import { VideoWatchPage } from "./components/VideoWatchPage";
import { useAuthStore } from "./store/useAuthStore";
import { useChatStore } from "./store/useChatStore";
import { useCreditsStore } from "./store/useCreditsStore";
import { useUiStore } from "./store/useUiStore";
import { useVideosStore } from "./store/useVideosStore";

const AdminPage = lazy(() => import("./components/AdminPage"));

function isAdminPath(): boolean {
  if (typeof window === "undefined") return false;
  return /^\/claus(?:\/.*)?$/.test(window.location.pathname);
}

function extractWatchJobId(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/video\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function App() {
  if (isAdminPath()) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
            <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
          </div>
        }
      >
        <AdminPage />
      </Suspense>
    );
  }

  const watchJobId = extractWatchJobId();
  if (watchJobId) {
    return <VideoWatchPage jobId={watchJobId} />;
  }

  return <WorkshopApp />;
}

function WorkshopApp() {
  const messages = useChatStore((s) => s.messages);
  const isDrafting = useChatStore((s) => s.isDrafting);
  const error = useChatStore((s) => s.error);
  const clearError = useChatStore((s) => s.clearError);
  const loadConfig = useChatStore((s) => s.loadConfig);
  const generateVideo = useChatStore((s) => s.generateVideo);
  const syncForUser = useChatStore((s) => s.syncForUser);

  const initAuth = useAuthStore((s) => s.initAuth);
  const authEnabled = useAuthStore((s) => s.enabled);
  const authInitialized = useAuthStore((s) => s.initialized);
  const authUserId = useAuthStore((s) => s.user?.id ?? null);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const pendingScript = useAuthStore((s) => s.pendingScript);
  const consumePendingScript = useAuthStore((s) => s.consumePendingScript);

  const activeSection = useUiStore((s) => s.activeSection);
  const loadCredits = useCreditsStore((s) => s.loadCredits);
  const loadJobs = useVideosStore((s) => s.loadJobs);
  const clearJobs = useVideosStore((s) => s.clearJobs);
  const hasLoadedJobs = useVideosStore((s) => s.hasLoaded);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void loadConfig();
    void initAuth();
  }, [loadConfig, initAuth]);

  // Load chat history & credit balance for the active Supabase user (both guests & signed-in users).
  useEffect(() => {
    if (!authInitialized) return;
    void loadCredits();
    if (!authEnabled) return;
    void syncForUser(authUserId);
  }, [authInitialized, authEnabled, authUserId, isAnonymous, syncForUser, loadCredits]);

  // Load past videos when signed in (or when auth is disabled), and clear on sign-out.
  useEffect(() => {
    if (!authInitialized) return;
    if (authEnabled && isAnonymous) {
      clearJobs();
      return;
    }
    if (!hasLoadedJobs || activeSection === "videos") {
      void loadJobs();
    }
  }, [authInitialized, authEnabled, isAnonymous, activeSection, hasLoadedJobs, loadJobs, clearJobs]);

  // If the user just upgraded from anonymous -> email/Google (including after OAuth redirect),
  // automatically continue generating the script they clicked on.
  useEffect(() => {
    if (authInitialized && !isAnonymous && pendingScript) {
      const script = consumePendingScript();
      if (script) {
        void generateVideo(script);
      }
    }
  }, [authInitialized, isAnonymous, pendingScript, consumePendingScript, generateVideo]);

  useEffect(() => {
    if (activeSection === "chats") {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isDrafting, activeSection]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Header />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <NavRail />
        <Sidebar />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeSection === "chats" ? (
            <>
              <main className="flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
                  {messages.map((msg) => (
                    <ChatMessage key={msg.id} message={msg} />
                  ))}

                  {isDrafting && (
                    <div className="flex items-center gap-2.5 pl-11 text-xs text-amber-600 dark:text-amber-300">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Santa&apos;s elves are writing the script...</span>
                    </div>
                  )}

                  {error && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:text-red-200">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
                        <span>{error}</span>
                      </div>
                      <button
                        type="button"
                        onClick={clearError}
                        className="rounded-lg p-1 text-red-600 hover:bg-red-500/10 dark:text-red-300 dark:hover:bg-white/10"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  <div ref={bottomRef} />
                </div>
              </main>

              <ChatInput />
            </>
          ) : activeSection === "videos" ? (
            <VideoDetailPane />
          ) : (
            <SettingsPage />
          )}
        </div>
      </div>

      <MobileBottomNav />
      <AuthUpgradeModal />
      <CreditsModal />
      <SupportModal />
    </div>
  );
}

export default App;
