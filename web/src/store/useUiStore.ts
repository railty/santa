import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DurationMode } from "../types";

export type AppSection = "chats" | "videos" | "settings";
export type ThemeMode = "dark" | "light";
export type FontSizeMode = "small" | "middle" | "large";

function applyThemeToDocument(theme: ThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
}

function applyFontSizeToDocument(fontSize: FontSizeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.fontSize = fontSize;
}

interface UiState {
  theme: ThemeMode;
  fontSize: FontSizeMode;
  defaultDurationMode: DurationMode;
  activeSection: AppSection;
  sidebarOpen: boolean;
  mobileDrawerOpen: boolean;
  selectedVideoId: string | null;
  supportModalOpen: boolean;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setFontSize: (fontSize: FontSizeMode) => void;
  setDefaultDurationMode: (mode: DurationMode) => void;
  setActiveSection: (section: AppSection) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setMobileDrawerOpen: (open: boolean) => void;
  selectVideo: (jobId: string | null) => void;
  openSupportModal: () => void;
  closeSupportModal: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      fontSize: "middle",
      defaultDurationMode: "15s",
      activeSection: "chats",
      sidebarOpen: true,
      mobileDrawerOpen: false,
      selectedVideoId: null,
      supportModalOpen: false,

      setTheme: (theme) => {
        applyThemeToDocument(theme);
        set({ theme });
      },

      toggleTheme: () => {
        const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
        applyThemeToDocument(next);
        set({ theme: next });
      },

      setFontSize: (fontSize) => {
        applyFontSizeToDocument(fontSize);
        set({ fontSize });
      },

      setDefaultDurationMode: (defaultDurationMode) => set({ defaultDurationMode }),

      setActiveSection: (activeSection) => set({ activeSection }),

      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),

      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

      setMobileDrawerOpen: (mobileDrawerOpen) => set({ mobileDrawerOpen }),

      selectVideo: (selectedVideoId) => set({ selectedVideoId }),

      openSupportModal: () => set({ supportModalOpen: true }),

      closeSupportModal: () => set({ supportModalOpen: false }),
    }),
    {
      name: "santa-ui-prefs-v1",
      partialize: (state) => ({
        theme: state.theme,
        fontSize: state.fontSize,
        defaultDurationMode: state.defaultDurationMode,
        sidebarOpen: state.sidebarOpen,
      }),
      onRehydrateStorage: () => (state) => {
        applyThemeToDocument(state?.theme ?? "dark");
        applyFontSizeToDocument(state?.fontSize ?? "middle");
      },
    },
  ),
);
