import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AppSection = "chats" | "videos";
export type ThemeMode = "dark" | "light";

function applyThemeToDocument(theme: ThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
}

interface UiState {
  theme: ThemeMode;
  activeSection: AppSection;
  sidebarOpen: boolean;
  mobileDrawerOpen: boolean;
  selectedVideoId: string | null;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setActiveSection: (section: AppSection) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setMobileDrawerOpen: (open: boolean) => void;
  selectVideo: (jobId: string | null) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      activeSection: "chats",
      sidebarOpen: true,
      mobileDrawerOpen: false,
      selectedVideoId: null,

      setTheme: (theme) => {
        applyThemeToDocument(theme);
        set({ theme });
      },

      toggleTheme: () => {
        const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
        applyThemeToDocument(next);
        set({ theme: next });
      },

      setActiveSection: (activeSection) => set({ activeSection }),

      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),

      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

      setMobileDrawerOpen: (mobileDrawerOpen) => set({ mobileDrawerOpen }),

      selectVideo: (selectedVideoId) => set({ selectedVideoId }),
    }),
    {
      name: "santa-ui-prefs-v1",
      partialize: (state) => ({
        theme: state.theme,
        sidebarOpen: state.sidebarOpen,
      }),
      onRehydrateStorage: () => (state) => {
        applyThemeToDocument(state?.theme ?? "dark");
      },
    },
  ),
);
