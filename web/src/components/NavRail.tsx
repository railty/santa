import { Film, LifeBuoy, MessageSquare, Settings } from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import { useUiStore, type AppSection } from "../store/useUiStore";
import { useVideosStore } from "../store/useVideosStore";

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { id: "chats", label: "Chats", icon: MessageSquare },
  { id: "videos", label: "My Videos", icon: Film },
];

export function NavRail() {
  const activeSection = useUiStore((s) => s.activeSection);
  const setActiveSection = useUiStore((s) => s.setActiveSection);
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const setSidebarOpen = useUiStore((s) => s.setSidebarOpen);
  const openSupportModal = useUiStore((s) => s.openSupportModal);

  const activeJobId = useChatStore((s) => s.activeJobId);
  const jobsCount = useVideosStore((s) => s.jobs.length);

  const handleSelect = (section: AppSection) => {
    if (section === "settings") {
      setActiveSection("settings");
      return;
    }

    if (activeSection === section) {
      // Clicking the active section when sidebar is collapsed re-opens it
      if (!sidebarOpen) setSidebarOpen(true);
    } else {
      setActiveSection(section);
      if (!sidebarOpen) setSidebarOpen(true);
    }
  };

  const isSettingsActive = activeSection === "settings";

  return (
    <nav
      aria-label="Workspace sections"
      className="hidden w-14 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-slate-50/90 py-3 md:flex dark:border-white/10 dark:bg-slate-950/80"
    >
      <div className="flex flex-col items-center gap-2">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeSection === id;
          const showPulse = id === "videos" && Boolean(activeJobId);

          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelect(id)}
              title={label}
              aria-label={label}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition ${
                isActive
                  ? "bg-red-600/12 text-red-600 shadow-xs ring-1 ring-red-500/25 dark:bg-red-500/20 dark:text-red-300 dark:ring-red-400/30"
                  : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              <Icon className="h-5 w-5" />
              {showPulse && (
                <span className="absolute right-1.5 top-1.5 flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
                </span>
              )}
              {!showPulse && id === "videos" && jobsCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-slate-200 px-1 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {jobsCount > 99 ? "99+" : jobsCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bottom utility items: Support & Settings */}
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={openSupportModal}
          title="Support & Feedback"
          aria-label="Support and Feedback"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <LifeBuoy className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => handleSelect("settings")}
          title="Settings"
          aria-label="Settings"
          aria-current={isSettingsActive ? "page" : undefined}
          className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
            isSettingsActive
              ? "bg-red-600/12 text-red-600 shadow-xs ring-1 ring-red-500/25 dark:bg-red-500/20 dark:text-red-300 dark:ring-red-400/30"
              : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          }`}
        >
          <Settings className="h-5 w-5" />
        </button>
      </div>
    </nav>
  );
}
