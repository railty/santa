import type { Session, User } from "@supabase/supabase-js";
import { create } from "zustand";
import { trackCompleteRegistration } from "../lib/analytics";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import type { SantaScriptDraft } from "../types";

interface AuthState {
  /** Whether Supabase env vars are configured */
  enabled: boolean;
  /** True once initial getSession / signInAnonymously finishes */
  initialized: boolean;
  session: Session | null;
  user: User | null;
  isAnonymous: boolean;
  email: string | null;
  authError: string | null;
  isSubmitting: boolean;

  /** Upgrade modal state */
  upgradeModalOpen: boolean;
  pendingScript: SantaScriptDraft | null;
  otpEmail: string | null;

  initAuth: () => Promise<void>;
  openUpgradeModal: (script?: SantaScriptDraft | null) => void;
  closeUpgradeModal: () => void;
  clearAuthError: () => void;
  consumePendingScript: () => SantaScriptDraft | null;

  /** Step 1 of email sign-in: sends 6-digit OTP / magic link to verify email ownership */
  requestEmailUpgrade: (email: string) => Promise<boolean>;
  /** Step 2 of email sign-in: verifies 6-digit OTP code in-place */
  verifyEmailOtp: (token: string) => Promise<boolean>;
  /** Reset OTP step back to email entry */
  resetOtpStep: () => void;
  /** Upgrade anonymous account with Google OAuth (or sign in if existing) */
  continueWithGoogle: () => Promise<void>;
  /** Sign out and start a fresh anonymous guest session */
  signOut: () => Promise<void>;
}

const PENDING_SCRIPT_STORAGE_KEY = "santa_pending_script_v1";
const PENDING_SCRIPT_TTL_MS = 30 * 60 * 1000;

interface StoredPendingScript {
  script: SantaScriptDraft;
  savedAt: number;
}

function savePendingScriptToStorage(script: SantaScriptDraft | null) {
  try {
    if (script) {
      const payload: StoredPendingScript = { script, savedAt: Date.now() };
      localStorage.setItem(PENDING_SCRIPT_STORAGE_KEY, JSON.stringify(payload));
    } else {
      localStorage.removeItem(PENDING_SCRIPT_STORAGE_KEY);
    }
    sessionStorage.removeItem(PENDING_SCRIPT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function loadPendingScriptFromStorage(): SantaScriptDraft | null {
  try {
    const raw =
      localStorage.getItem(PENDING_SCRIPT_STORAGE_KEY) ??
      sessionStorage.getItem(PENDING_SCRIPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPendingScript | SantaScriptDraft;
    if ("script" in parsed && typeof parsed.savedAt === "number") {
      if (Date.now() - parsed.savedAt > PENDING_SCRIPT_TTL_MS) {
        localStorage.removeItem(PENDING_SCRIPT_STORAGE_KEY);
        return null;
      }
      return parsed.script;
    }
    return parsed as SantaScriptDraft;
  } catch {
    return null;
  }
}

function deriveUserFields(session: Session | null) {
  const user = session?.user ?? null;
  const isAnonymous = Boolean(user?.is_anonymous || !user?.email || !user?.email_confirmed_at);
  const email = user?.email ?? null;
  return { session, user, isAnonymous, email };
}

let authSubscriptionInitialized = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  enabled: isSupabaseConfigured,
  initialized: !isSupabaseConfigured,
  session: null,
  user: null,
  isAnonymous: true,
  email: null,
  authError: null,
  isSubmitting: false,

  upgradeModalOpen: false,
  pendingScript: loadPendingScriptFromStorage(),
  otpEmail: null,

  initAuth: async () => {
    if (!supabase) {
      set({ enabled: false, initialized: true });
      return;
    }

    if (!authSubscriptionInitialized) {
      authSubscriptionInitialized = true;
      supabase.auth.onAuthStateChange((event, session) => {
        const derived = deriveUserFields(session);
        const wasAnonymous = get().isAnonymous;
        if (wasAnonymous && !derived.isAnonymous && derived.user?.id && event === "SIGNED_IN") {
          trackCompleteRegistration(derived.user.id, "oauth");
        }
        set((state) => ({
          ...derived,
          initialized: true,
          // Automatically close upgrade modal once user has a verified email
          upgradeModalOpen: !derived.isAnonymous ? false : state.upgradeModalOpen,
        }));
      });
    }

    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        set({ authError: error.message, initialized: true });
        return;
      }

      if (data.session) {
        set({ ...deriveUserFields(data.session), initialized: true });
        return;
      }

      // No existing session in localStorage — start an anonymous guest session
      const { data: anonData, error: anonError } = await supabase.auth.signInAnonymously({
        options: { data: { project: "santa" } },
      });
      if (anonError) {
        set({ authError: anonError.message, initialized: true });
        return;
      }

      set({ ...deriveUserFields(anonData.session), initialized: true });
    } catch (err) {
      set({
        authError: err instanceof Error ? err.message : "Failed to initialize auth",
        initialized: true,
      });
    }
  },

  openUpgradeModal: (script = null) => {
    if (script) {
      savePendingScriptToStorage(script);
    }
    set({
      upgradeModalOpen: true,
      pendingScript: script ?? get().pendingScript,
      authError: null,
    });
  },

  closeUpgradeModal: () => {
    set({
      upgradeModalOpen: false,
      authError: null,
      otpEmail: null,
    });
  },

  clearAuthError: () => set({ authError: null }),

  consumePendingScript: () => {
    const script = get().pendingScript;
    if (script) {
      savePendingScriptToStorage(null);
      set({ pendingScript: null });
    }
    return script;
  },

  resetOtpStep: () => set({ otpEmail: null, authError: null }),

  requestEmailUpgrade: async (rawEmail) => {
    if (!supabase) return false;
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      set({ authError: "Please enter a valid email address." });
      return false;
    }

    set({ isSubmitting: true, authError: null });

    try {
      // Always use signInWithOtp (never updateUser({ email }) on an anonymous session):
      // updateUser auto-confirms without sending an OTP when Supabase "Confirm email"
      // (mailer_autoconfirm) is off, which would allow claiming any unverified email.
      // signInWithOtp always requires proving inbox ownership via the 6-digit code or
      // magic link before issuing a session; useChatStore promotes the active guest chat.
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: window.location.origin,
          shouldCreateUser: true,
          data: { project: "santa" },
        },
      });

      if (otpError) {
        set({ isSubmitting: false, authError: otpError.message });
        return false;
      }

      set({
        isSubmitting: false,
        otpEmail: email,
      });
      return true;
    } catch (err) {
      set({
        isSubmitting: false,
        authError: err instanceof Error ? err.message : "Failed to send verification email",
      });
      return false;
    }
  },

  verifyEmailOtp: async (rawToken) => {
    if (!supabase) return false;
    const token = rawToken.trim();
    const { otpEmail } = get();
    if (!otpEmail || !token) {
      set({ authError: "Please enter the verification code from your email." });
      return false;
    }

    set({ isSubmitting: true, authError: null });

    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: otpEmail,
        token,
        type: "email",
      });

      if (error) {
        set({ isSubmitting: false, authError: error.message });
        return false;
      }

      const derived = deriveUserFields(data.session);
      if (!derived.isAnonymous && derived.user?.id) {
        trackCompleteRegistration(derived.user.id, "email_otp");
      }
      set({
        ...derived,
        isSubmitting: false,
        upgradeModalOpen: false,
        otpEmail: null,
      });
      return true;
    } catch (err) {
      set({
        isSubmitting: false,
        authError: err instanceof Error ? err.message : "Invalid or expired code",
      });
      return false;
    }
  },

  continueWithGoogle: async () => {
    if (!supabase) return;
    set({ isSubmitting: true, authError: null });

    try {
      const { user, isAnonymous } = get();

      if (user && isAnonymous) {
        // Prefer linking Google identity to preserve the anonymous user_id
        const { error } = await supabase.auth.linkIdentity({
          provider: "google",
          options: { redirectTo: window.location.origin },
        });

        if (!error) {
          // Browser will redirect to Google OAuth
          return;
        }

        // Fall back to standard Google OAuth sign-in if identity is already linked elsewhere
        const { error: oauthError } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: window.location.origin },
        });

        if (oauthError) {
          set({ isSubmitting: false, authError: oauthError.message });
        }
        return;
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });

      if (error) {
        set({ isSubmitting: false, authError: error.message });
      }
    } catch (err) {
      set({
        isSubmitting: false,
        authError: err instanceof Error ? err.message : "Google sign-in failed",
      });
    }
  },

  signOut: async () => {
    if (!supabase) return;
    set({ isSubmitting: true, authError: null });
    try {
      await supabase.auth.signOut();
      const { data } = await supabase.auth.signInAnonymously({
        options: { data: { project: "santa" } },
      });
      set({
        ...deriveUserFields(data.session),
        isSubmitting: false,
      });
    } catch (err) {
      set({
        isSubmitting: false,
        authError: err instanceof Error ? err.message : "Failed to sign out",
      });
    }
  },
}));
