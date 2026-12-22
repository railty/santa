import { AlertTriangle, Loader2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef } from "react";
import { AuthUpgradeModal } from "./components/AuthUpgradeModal";
import { ChatInput } from "./components/ChatInput";
import { ChatMessage } from "./components/ChatMessage";
import { ChatStarters } from "./components/ChatStarters";
import { CreditsModal } from "./components/CreditsModal";
import { Header } from "./components/Header";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { NavRail } from "./components/NavRail";
import { PrivacyPage } from "./components/PrivacyPage";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar } from "./components/Sidebar";
import { SupportModal } from "./components/SupportModal";
import { TermsPage } from "./components/TermsPage";
import { VideoDetailPane } from "./components/VideoDetailPane";
import { VideoWatchPage } from "./components/VideoWatchPage";
import {
  buildChatPath,
  CHATS_BASE_PATH,
  hasUrlAuthParams,
  navigateTo,
  useAppRoute,
  type AppRoute,
} from "./lib/router";
import { useAuthStore } from "./store/useAuthStore";
import { useChatStore } from "./store/useChatStore";
import { useCreditsStore } from "./store/useCreditsStore";
import { useUiStore } from "./store/useUiStore";
import { useVideosStore } from "./store/useVideosStore";

const AdminPage = lazy(() => import("./components/AdminPage"));

type WorkshopRoute = Extract<AppRoute, { kind: "chats" | "videos" | "settings" }>;

export function App() {
  const route = useAppRoute();

  if (route.kind === "admin") {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
            <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
          </div>
        }
      >
        <AdminPage userId={route.userId} />
      </Suspense>
    );
  }

  if (route.kind === "terms") {
    return <TermsPage />;
  }

  if (route.kind === "privacy") {
    return <PrivacyPage />;
  }

  if (route.kind === "watch") {
    return <VideoWatchPage jobId={route.jobId} />;
  }

  return <WorkshopApp route={route} />;
}

function WorkshopApp({ route }: { route: WorkshopRoute }) {
  const messages = useChatStore((s) => s.messages);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const ownerUserId = useChatStore((s) => s.ownerUserId);
  const conversations = useChatStore((s) => s.conversations);
  const conversationsLoaded = useChatStore((s) => s.conversationsLoaded);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const resetChat = useChatStore((s) => s.resetChat);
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
  const confirmStripeTopupSession = useCreditsStore((s) => s.confirmStripeTopupSession);
  const loadJobs = useVideosStore((s) => s.loadJobs);
  const clearJobs = useVideosStore((s) => s.clearJobs);
  const hasLoadedJobs = useVideosStore((s) => s.hasLoaded);

  const mainRef = useRef<HTMLElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevRouteRef = useRef<WorkshopRoute | null>(null);
  const handledStripeSessionRef = useRef<string | null>(null);

  useEffect(() => {
    void loadConfig();
    void initAuth();
  }, [loadConfig, initAuth]);

  // Handle redirect back from Stripe Checkout (?topup=success&session_id=cs_...)
  useEffect(() => {
    if (!authInitialized || isAnonymous) return;
    const params = new URLSearchParams(window.location.search);
    const topupStatus = params.get("topup");
    const sessionId = params.get("session_id");
    if (!topupStatus) return;

    // Clean Stripe params from the address bar immediately
    params.delete("topup");
    params.delete("session_id");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", cleanUrl);

    if (topupStatus === "success" && sessionId && handledStripeSessionRef.current !== sessionId) {
      handledStripeSessionRef.current = sessionId;
      void confirmStripeTopupSession(sessionId);
    }
  }, [authInitialized, isAnonymous, confirmStripeTopupSession]);

  // Keep UI section & selected video synchronized with browser URL (initial load & Back/Forward).
  useEffect(() => {
    const ui = useUiStore.getState();
    if (route.kind === "settings") {
      if (ui.activeSection !== "settings") {
        ui.setActiveSection("settings", { syncUrl: false });
      }
      return;
    }
    if (route.kind === "videos") {
      if (ui.activeSection !== "videos") {
        ui.setActiveSection("videos", { syncUrl: false });
      }
      if (route.jobId && ui.selectedVideoId !== route.jobId) {
        ui.selectVideo(route.jobId, { syncUrl: false });
      }
      return;
    }
    if (ui.activeSection !== "chats") {
      ui.setActiveSection("chats", { syncUrl: false });
    }
  }, [route]);

  // Keep /chats/:conversationId synchronized with the active conversation.
  useEffect(() => {
    const prevRoute = prevRouteRef.current;
    prevRouteRef.current = route;

    if (route.kind !== "chats") return;
    if (!authInitialized) return;
    if (authEnabled && !conversationsLoaded) return;

    const hasUserMsgs = messages.some((m) => m.role === "user");

    if (route.conversationId) {
      if (route.conversationId === activeConversationId) {
        return;
      }

      const { isDrafting: draftingNow, isStartingJob: startingNow } = useChatStore.getState();
      if (draftingNow || startingNow) return;

      let cancelled = false;
      void selectConversation(route.conversationId, { syncUrl: false }).then((loaded) => {
        if (cancelled || loaded) return;
        const latest = useChatStore.getState();
        if (latest.isDrafting || latest.isStartingJob) return;
        // Conversation not found or belongs to another account — fall back cleanly to /chats.
        resetChat(undefined, { syncUrl: false });
        navigateTo(CHATS_BASE_PATH, { replace: true });
      });
      return () => {
        cancelled = true;
      };
    }

    // User navigated via Back/Forward from /chats/:id to a fresh /chats history entry.
    if (prevRoute?.kind === "chats" && prevRoute.conversationId && hasUserMsgs) {
      const { isDrafting: draftingNow, isStartingJob: startingNow } = useChatStore.getState();
      if (!draftingNow && !startingNow) {
        resetChat(undefined, { syncUrl: false });
      }
      return;
    }

    // If an active saved conversation is already loaded (e.g. switching back to Chats tab or
    // reloading root with an existing chat), reflect its ID in the URL unless OAuth params exist.
    const isSavedConversation =
      hasUserMsgs || conversations.some((c) => c.id === activeConversationId);
    if (isSavedConversation && !hasUrlAuthParams()) {
      navigateTo(buildChatPath(activeConversationId), { replace: true });
    }
  }, [
    route,
    authInitialized,
    authEnabled,
    conversationsLoaded,
    activeConversationId,
    conversations,
    messages,
    selectConversation,
    resetChat,
  ]);

  // Load chat history & credit balance for the active Supabase user (both guests & signed-in users).
  useEffect(() => {
    if (!authInitialized) return;
    void loadCredits();
    if (!authEnabled) return;
    void syncForUser(authUserId, isAnonymous);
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
  // wait until the conversation store has synced/promoted the guest chat for the signed-in user,
  // then automatically continue generating the script they clicked on.
  useEffect(() => {
    if (!authInitialized || isAnonymous || !pendingScript) return;
    if (authEnabled && (ownerUserId !== authUserId || !conversationsLoaded)) return;
    const script = consumePendingScript();
    if (script) {
      void generateVideo(script);
    }
  }, [
    authInitialized,
    authEnabled,
    authUserId,
    ownerUserId,
    conversationsLoaded,
    isAnonymous,
    pendingScript,
    consumePendingScript,
    generateVideo,
  ]);

  useEffect(() => {
    if (activeSection !== "chats") return;
    const hasUserMsgs = messages.some((m) => m.role === "user");
    if (hasUserMsgs || isDrafting) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    } else {
      mainRef.current?.scrollTo({ top: 0 });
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
              <main ref={mainRef} className="flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
                  {messages.map((msg) => (
                    <ChatMessage key={msg.id} message={msg} />
                  ))}

                  {!messages.some((m) => m.role === "user") && <ChatStarters />}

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
