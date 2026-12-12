import { Film, MessageSquare, Settings } from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import { useUiStore, type AppSection } from "../store/useUiStore";
import { useVideosStore } from "../store/useVideosStore";

const TABS: Array<{ id: AppSection; label: string; icon: typeof MessageSquare }> = [
  { id: "chats", label: "Chats", icon: MessageSquare },
  { id: "videos", label: "Videos", icon: Film },
  { id: "settings", label: "Settings", icon: Settings },
];

export function MobileBottomNav() {
  const activeSection = useUiStore((s) => s.activeSection);
  const setActiveSection = useUiStore((s) => s.setActiveSection);
  const activeJobId = useChatStore((s) => s.activeJobId);
  const jobsCount = useVideosStore((s) => s.jobs.length);

  return (
    <nav
      aria-label="Mobile navigation"
      className="z-20 flex shrink-0 items-center justify-around border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md md:hidden dark:border-white/10 dark:bg-slate-950/90"
    >
      {TABS.map(({ id, label, icon: Icon }) => {
        const isActive = activeSection === id;
        const showPulse = id === "videos" && Boolean(activeJobId);

        return (
          <button
            key={id}
            type="button"
            onClick={() => setActiveSection(id)}
            aria-current={isActive ? "page" : undefined}
            className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-xs font-medium transition ${
              isActive
                ? "text-red-600 dark:text-amber-400"
                : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <div className="relative">
              <Icon className="h-5 w-5" />
              {showPulse && (
                <span className="absolute -right-1 -top-0.5 flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
                </span>
              )}
              {!showPulse && id === "videos" && jobsCount > 0 && (
                <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-slate-200 px-1 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {jobsCount > 99 ? "99+" : jobsCount}
                </span>
              )}
            </div>
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
