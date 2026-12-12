import { AlertTriangle, Loader2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { AuthUpgradeModal } from "./components/AuthUpgradeModal";
import { ChatInput } from "./components/ChatInput";
import { ChatMessage } from "./components/ChatMessage";
import { Header } from "./components/Header";
import { VideoWatchPage } from "./components/VideoWatchPage";
import { useAuthStore } from "./store/useAuthStore";
import { useChatStore } from "./store/useChatStore";

function extractWatchJobId(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/video\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function App() {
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

  const initAuth = useAuthStore((s) => s.initAuth);
  const authInitialized = useAuthStore((s) => s.initialized);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const pendingScript = useAuthStore((s) => s.pendingScript);
  const consumePendingScript = useAuthStore((s) => s.consumePendingScript);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void loadConfig();
    void initAuth();
  }, [loadConfig, initAuth]);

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
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isDrafting]);

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-6">
        {messages.map((msg) => (
          <ChatMessage key={msg.id} message={msg} />
        ))}

        {isDrafting && (
          <div className="flex items-center gap-2.5 pl-11 text-xs text-amber-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Santa&apos;s elves are writing the script...</span>
          </div>
        )}

        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-950/60 px-4 py-3 text-sm text-red-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="rounded-lg p-1 text-red-300 hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </main>

      <ChatInput />
      <AuthUpgradeModal />
    </div>
  );
}

export default App;
