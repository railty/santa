import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  buildVideoPath,
  CHATS_BASE_PATH,
  getCurrentRoute,
  navigateTo,
  SETTINGS_PATH,
} from "../lib/router";
import type { DurationMode, SantaSceneSelection } from "../types";

export type AppSection = "chats" | "videos" | "settings";
export type ThemeMode = "dark" | "light";
export type FontSizeMode = "small" | "middle" | "large";

export interface RouteSyncOptions {
  syncUrl?: boolean;
  replace?: boolean;
}

const initialRoute = getCurrentRoute();
const initialSection: AppSection =
  initialRoute.kind === "videos"
    ? "videos"
    : initialRoute.kind === "settings"
      ? "settings"
      : "chats";
const initialSelectedVideoId = initialRoute.kind === "videos" ? initialRoute.jobId : null;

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
  defaultScene: SantaSceneSelection;
  activeSection: AppSection;
  sidebarOpen: boolean;
  mobileDrawerOpen: boolean;
  selectedVideoId: string | null;
  supportModalOpen: boolean;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setFontSize: (fontSize: FontSizeMode) => void;
  setDefaultDurationMode: (mode: DurationMode) => void;
  setDefaultScene: (scene: SantaSceneSelection) => void;
  setActiveSection: (section: AppSection, options?: RouteSyncOptions) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setMobileDrawerOpen: (open: boolean) => void;
  selectVideo: (jobId: string | null, options?: RouteSyncOptions) => void;
  openSupportModal: () => void;
  closeSupportModal: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      fontSize: "middle",
      defaultDurationMode: "15s",
      defaultScene: "random",
      activeSection: initialSection,
      sidebarOpen: true,
      mobileDrawerOpen: false,
      selectedVideoId: initialSelectedVideoId,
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

      setDefaultScene: (defaultScene) => set({ defaultScene }),

      setActiveSection: (activeSection, options) => {
        set({ activeSection });
        if (options?.syncUrl === false) return;
        if (activeSection === "settings") {
          navigateTo(SETTINGS_PATH, { replace: options?.replace });
        } else if (activeSection === "videos") {
          navigateTo(buildVideoPath(get().selectedVideoId), { replace: options?.replace });
        } else {
          navigateTo(CHATS_BASE_PATH, { replace: options?.replace });
        }
      },

      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),

      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

      setMobileDrawerOpen: (mobileDrawerOpen) => set({ mobileDrawerOpen }),

      selectVideo: (selectedVideoId, options) => {
        set({ selectedVideoId });
        if (options?.syncUrl === false) return;
        if (get().activeSection === "videos") {
          navigateTo(buildVideoPath(selectedVideoId), { replace: options?.replace });
        }
      },

      openSupportModal: () => set({ supportModalOpen: true }),

      closeSupportModal: () => set({ supportModalOpen: false }),
    }),
    {
      name: "santa-ui-prefs-v1",
      partialize: (state) => ({
        theme: state.theme,
        fontSize: state.fontSize,
        defaultDurationMode: state.defaultDurationMode,
        defaultScene: state.defaultScene,
        sidebarOpen: state.sidebarOpen,
      }),
      onRehydrateStorage: () => (state) => {
        applyThemeToDocument(state?.theme ?? "dark");
        applyFontSizeToDocument(state?.fontSize ?? "middle");
      },
    },
  ),
);
