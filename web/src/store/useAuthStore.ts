import type { Session, User } from "@supabase/supabase-js";
import { create } from "zustand";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import type { SantaScriptDraft } from "../types";

export type EmailUpgradeMode = "email_change" | "existing_signin";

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
  otpMode: EmailUpgradeMode | null;

  initAuth: () => Promise<void>;
  openUpgradeModal: (script?: SantaScriptDraft | null) => void;
  closeUpgradeModal: () => void;
  clearAuthError: () => void;
  consumePendingScript: () => SantaScriptDraft | null;

  /** Step 1 of email upgrade: sends OTP/magic link to email */
  requestEmailUpgrade: (email: string) => Promise<boolean>;
  /** Step 2 of email upgrade: verifies 6-digit OTP code in-place */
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
  const isAnonymous = Boolean(user?.is_anonymous || !user?.email);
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
  otpMode: null,

  initAuth: async () => {
    if (!supabase) {
      set({ enabled: false, initialized: true });
      return;
    }

    if (!authSubscriptionInitialized) {
      authSubscriptionInitialized = true;
      supabase.auth.onAuthStateChange((_event, session) => {
        const derived = deriveUserFields(session);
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
      const { data: anonData, error: anonError } = await supabase.auth.signInAnonymously();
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
      otpMode: null,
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

  resetOtpStep: () => set({ otpEmail: null, otpMode: null, authError: null }),

  requestEmailUpgrade: async (rawEmail) => {
    if (!supabase) return false;
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      set({ authError: "Please enter a valid email address." });
      return false;
    }

    set({ isSubmitting: true, authError: null });

    try {
      const { user, isAnonymous } = get();

      if (user && isAnonymous) {
        // Attempt in-place upgrade of the anonymous user so user_id stays the same
        const { error } = await supabase.auth.updateUser(
          { email },
          { emailRedirectTo: window.location.origin },
        );

        if (!error) {
          set({
            isSubmitting: false,
            otpEmail: email,
            otpMode: "email_change",
          });
          return true;
        }

        // If this email already belongs to an existing account, fall back to OTP sign-in
        const msg = error.message.toLowerCase();
        const isConflict =
          msg.includes("already") ||
          msg.includes("registered") ||
          msg.includes("exists") ||
          error.status === 422;

        if (!isConflict) {
          set({ isSubmitting: false, authError: error.message });
          return false;
        }
      }

      // Existing user (or no anonymous session): send OTP / magic link sign-in
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: window.location.origin,
          shouldCreateUser: true,
        },
      });

      if (otpError) {
        set({ isSubmitting: false, authError: otpError.message });
        return false;
      }

      set({
        isSubmitting: false,
        otpEmail: email,
        otpMode: "existing_signin",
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
    const { otpEmail, otpMode } = get();
    if (!otpEmail || !token) {
      set({ authError: "Please enter the verification code from your email." });
      return false;
    }

    set({ isSubmitting: true, authError: null });

    try {
      const type = otpMode === "email_change" ? "email_change" : "email";
      const { data, error } = await supabase.auth.verifyOtp({
        email: otpEmail,
        token,
        type,
      });

      if (error) {
        set({ isSubmitting: false, authError: error.message });
        return false;
      }

      set({
        ...deriveUserFields(data.session),
        isSubmitting: false,
        upgradeModalOpen: false,
        otpEmail: null,
        otpMode: null,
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
      const { data } = await supabase.auth.signInAnonymously();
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
