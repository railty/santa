import { useSyncExternalStore } from "react";

export type AppRoute =
  | { kind: "admin"; userId: string | null }
  | { kind: "terms" }
  | { kind: "privacy" }
  | { kind: "watch"; jobId: string }
  | { kind: "chats"; conversationId: string | null }
  | { kind: "videos"; jobId: string | null }
  | { kind: "settings" };

export const ADMIN_BASE_PATH = "/claus";
export const CHATS_BASE_PATH = "/chats";
export const VIDEOS_BASE_PATH = "/videos";
export const SETTINGS_PATH = "/settings";

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parsePath(pathname: string): AppRoute {
  const adminUserMatch = pathname.match(/^\/claus\/users\/([^/]+)(?:\/.*)?$/);
  if (adminUserMatch) {
    return { kind: "admin", userId: safeDecode(adminUserMatch[1]) };
  }
  if (/^\/claus(?:\/.*)?$/.test(pathname)) {
    return { kind: "admin", userId: null };
  }
  if (/^\/terms(?:\/.*)?$/.test(pathname)) {
    return { kind: "terms" };
  }
  if (/^\/privacy(?:\/.*)?$/.test(pathname)) {
    return { kind: "privacy" };
  }

  const watchMatch = pathname.match(/^\/video\/([^/]+)\/?$/);
  if (watchMatch) {
    return { kind: "watch", jobId: safeDecode(watchMatch[1]) };
  }

  const videoMatch = pathname.match(/^\/videos\/([^/]+)\/?$/);
  if (videoMatch) {
    return { kind: "videos", jobId: safeDecode(videoMatch[1]) };
  }
  if (/^\/videos\/?$/.test(pathname)) {
    return { kind: "videos", jobId: null };
  }

  const chatMatch = pathname.match(/^\/chats\/([^/]+)\/?$/);
  if (chatMatch) {
    return { kind: "chats", conversationId: safeDecode(chatMatch[1]) };
  }
  if (/^\/chats\/?$/.test(pathname)) {
    return { kind: "chats", conversationId: null };
  }

  if (/^\/settings\/?$/.test(pathname)) {
    return { kind: "settings" };
  }

  return { kind: "chats", conversationId: null };
}

export function buildAdminPath(userId?: string | null): string {
  return userId ? `${ADMIN_BASE_PATH}/users/${encodeURIComponent(userId)}` : ADMIN_BASE_PATH;
}

export function buildChatPath(conversationId?: string | null): string {
  return conversationId ? `${CHATS_BASE_PATH}/${encodeURIComponent(conversationId)}` : CHATS_BASE_PATH;
}

export function buildVideoPath(jobId?: string | null): string {
  return jobId ? `${VIDEOS_BASE_PATH}/${encodeURIComponent(jobId)}` : VIDEOS_BASE_PATH;
}

export function hasUrlAuthParams(): boolean {
  if (typeof window === "undefined") return false;
  const search = window.location.search;
  const hash = window.location.hash;
  return (
    /[?&](code|token_hash|type|error_description)=/.test(search) ||
    /[#&](access_token|refresh_token|error_description)=/.test(hash)
  );
}

const DEFAULT_SSR_ROUTE: AppRoute = { kind: "chats", conversationId: null };

let cachedPathname: string | null = null;
let cachedRoute: AppRoute = DEFAULT_SSR_ROUTE;

export function getCurrentRoute(): AppRoute {
  if (typeof window === "undefined") return DEFAULT_SSR_ROUTE;
  const pathname = window.location.pathname;
  if (pathname !== cachedPathname) {
    cachedPathname = pathname;
    cachedRoute = parsePath(pathname);
  }
  return cachedRoute;
}

const listeners = new Set<() => void>();
let popstateBound = false;

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function ensurePopstateListener() {
  if (popstateBound || typeof window === "undefined") return;
  popstateBound = true;
  window.addEventListener("popstate", () => {
    notifyListeners();
  });
}

export function subscribeToRoute(listener: () => void): () => void {
  ensurePopstateListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function navigateTo(path: string, options?: { replace?: boolean }): void {
  if (typeof window === "undefined") return;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (window.location.pathname === normalized) return;

  if (options?.replace) {
    window.history.replaceState(null, "", normalized);
  } else {
    window.history.pushState(null, "", normalized);
  }
  notifyListeners();
}

export function useAppRoute(): AppRoute {
  return useSyncExternalStore(subscribeToRoute, getCurrentRoute, () => DEFAULT_SSR_ROUTE);
}
