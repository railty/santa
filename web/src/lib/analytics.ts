import type { DurationMode, SantaSceneId, SantaSceneSelection } from "../types";
import { supabase } from "./supabase";

const REG_TRACKED_KEY = "santa_reg_tracked_uid_v1";

function centsToUsd(cents: number): number {
  return Number((Math.max(0, cents) / 100).toFixed(2));
}

function safeFbq(
  method: "track" | "trackCustom",
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
) {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  try {
    if (options?.eventID) {
      window.fbq(method, eventName, params ?? {}, options);
    } else if (params) {
      window.fbq(method, eventName, params);
    } else {
      window.fbq(method, eventName);
    }
  } catch {
    // ignore pixel errors
  }
}

function safeGtag(eventName: string, params?: Record<string, unknown>) {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  try {
    window.gtag("event", eventName, params ?? {});
  } catch {
    // ignore gtag errors
  }
}

function safeUet(eventName: string, params?: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  try {
    window.uetq = window.uetq || [];
    window.uetq.push("event", eventName, params ?? {});
  } catch {
    // ignore uet errors
  }
}

/** Records an exact sample/demo video click in Supabase via the Worker API */
export function trackSampleVideoClick(
  videoId: SantaSceneId,
  source: "chat_starter" | "scene_picker" = "chat_starter",
) {
  if (typeof window === "undefined") return;
  void (async () => {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }
      await fetch("/api/events/sample-video", {
        method: "POST",
        headers,
        body: JSON.stringify({ videoId, source }),
        keepalive: true,
      });
    } catch {
      // ignore analytics errors
    }
  })();
}

/** Fired when a visitor submits the quick-start form (before script drafting) */
export function trackQuickStartSubmit(params: { hasProudMoment: boolean; hasAge: boolean }) {
  safeFbq("trackCustom", "QuickStartSubmit", {
    has_proud_moment: params.hasProudMoment,
    has_age: params.hasAge,
  });
  safeGtag("quick_start_submit", {
    has_proud_moment: params.hasProudMoment,
    has_age: params.hasAge,
  });
  safeUet("quick_start_submit", {});
}

/** Fired when Santa drafts a personalized script or user opens a sample video */
export function trackViewContent(params: {
  contentName: string;
  contentCategory?: string;
  valueCents?: number;
}) {
  const value = typeof params.valueCents === "number" ? centsToUsd(params.valueCents) : undefined;
  safeFbq("track", "ViewContent", {
    content_name: params.contentName,
    ...(params.contentCategory ? { content_category: params.contentCategory } : {}),
    ...(value !== undefined ? { value, currency: "USD" } : {}),
  });
  safeGtag("view_item", {
    item_name: params.contentName,
    ...(params.contentCategory ? { item_category: params.contentCategory } : {}),
    ...(value !== undefined ? { value, currency: "USD" } : {}),
  });
  safeUet("view_content", {
    event_label: params.contentName,
  });
}

/** Fired when user clicks Generate on a script or starts a Stripe credit top-up */
export function trackInitiateCheckout(params: {
  contentName: string;
  valueCents: number;
  contentCategory?: string;
}) {
  const value = centsToUsd(params.valueCents);
  safeFbq("track", "InitiateCheckout", {
    content_name: params.contentName,
    ...(params.contentCategory ? { content_category: params.contentCategory } : {}),
    value,
    currency: "USD",
  });
  safeGtag("begin_checkout", {
    value,
    currency: "USD",
    items: [{ item_name: params.contentName, item_category: params.contentCategory }],
  });
  safeUet("begin_checkout", {
    revenue_value: value,
    currency: "USD",
    event_label: params.contentName,
  });
}

/** Fired at each email-gate step so gate drop-off is measurable */
export function trackEmailGateStep(step: "opened" | "code_sent" | "code_resent") {
  safeFbq("trackCustom", "EmailGateStep", { step });
  safeGtag("email_gate_step", { step });
  safeUet("email_gate_step", { event_label: step });
}

/** Fired once per session/user when a guest completes email OTP or Google sign-in */
export function trackCompleteRegistration(userId: string, method: "email_otp" | "oauth") {
  if (typeof window === "undefined") return;
  try {
    if (sessionStorage.getItem(REG_TRACKED_KEY) === userId) return;
    sessionStorage.setItem(REG_TRACKED_KEY, userId);
  } catch {
    // ignore storage errors
  }
  safeFbq("track", "CompleteRegistration", {
    status: true,
    content_name: "Santa Workshop Account",
    registration_method: method,
  });
  safeGtag("sign_up", { method });
  safeUet("sign_up", { event_label: method });
}

/** Fired when a video generation job is successfully queued */
export function trackVideoGenerated(params: {
  jobId: string;
  durationMode: DurationMode;
  sceneId?: SantaSceneSelection;
  valueCents: number;
}) {
  const value = centsToUsd(params.valueCents);
  safeFbq(
    "trackCustom",
    "GenerateVideo",
    {
      content_name: `Santa ${params.durationMode} Video`,
      duration_mode: params.durationMode,
      ...(params.sceneId ? { scene_id: params.sceneId } : {}),
      value,
      currency: "USD",
    },
    { eventID: params.jobId },
  );
  safeGtag("generate_video", {
    transaction_id: params.jobId,
    duration_mode: params.durationMode,
    scene_id: params.sceneId,
    value,
    currency: "USD",
  });
  safeUet("generate_video", {
    revenue_value: value,
    currency: "USD",
    event_label: params.durationMode,
  });
}
