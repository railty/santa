import { supabase } from "../lib/supabase";
import type {
  CreditSummary,
  DurationMode,
  SantaScriptDraft,
  ServerConfig,
  VideoJob,
} from "../types";

export class InsufficientCreditsError extends Error {
  balanceCents: number;
  costCents: number;

  constructor(message: string, balanceCents: number, costCents: number) {
    super(message);
    this.name = "InsufficientCreditsError";
    this.balanceCents = balanceCents;
    this.costCents = costCents;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchServerConfig(): Promise<ServerConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error("Failed to load server config");
  return res.json();
}

export async function sendSantaChat(
  messages: Array<{ role: "user" | "assistant"; text: string }>,
  durationMode: DurationMode,
): Promise<{ reply: string; script: SantaScriptDraft | null }> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify({ messages, durationMode }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to contact Santa's script writer");
  }
  return data;
}

export async function startVideoGeneration(
  script: SantaScriptDraft,
): Promise<{ job: VideoJob; balanceCents?: number; costCents?: number }> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/videos", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify({
      childName: script.childName,
      lines: script.lines,
      durationMode: script.durationMode,
      sceneId: script.sceneId,
    }),
  });
  const data = await res.json();
  if (res.status === 402 || data.code === "INSUFFICIENT_CREDITS") {
    throw new InsufficientCreditsError(
      data.error || "Not enough credits to generate this video.",
      typeof data.balanceCents === "number" ? data.balanceCents : 0,
      typeof data.costCents === "number" ? data.costCents : 0,
    );
  }
  if (!res.ok) {
    throw new Error(data.error || "Failed to start video generation");
  }
  return {
    job: data.job,
    balanceCents: typeof data.balanceCents === "number" ? data.balanceCents : undefined,
    costCents: typeof data.costCents === "number" ? data.costCents : undefined,
  };
}

export async function fetchCredits(): Promise<CreditSummary> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/credits", { headers: authHeaders });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to load credits");
  }
  return data as CreditSummary;
}

export async function redeemCouponCode(
  code: string,
): Promise<{ ok: true; code: string; amountCents: number; balanceCents: number }> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/coupons/redeem", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify({ code }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to redeem coupon code");
  }
  return data as { ok: true; code: string; amountCents: number; balanceCents: number };
}

export async function createStripeCheckout(
  amountCents: number,
): Promise<{ url: string; sessionId: string }> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/stripe/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify({ amountCents }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Failed to start Stripe Checkout");
  }
  return data as { url: string; sessionId: string };
}

export async function confirmStripeTopup(sessionId: string): Promise<{
  ok: true;
  alreadyRecorded?: boolean;
  amountCents: number;
  balanceCents: number;
  paidBalanceCents?: number;
}> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/stripe/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders },
    body: JSON.stringify({ sessionId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Failed to confirm card payment");
  }
  return data as {
    ok: true;
    alreadyRecorded?: boolean;
    amountCents: number;
    balanceCents: number;
    paidBalanceCents?: number;
  };
}

export async function fetchJob(jobId: string): Promise<VideoJob> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/jobs/${jobId}`, { headers: authHeaders });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to fetch job status");
  }
  return data.job;
}

export async function fetchMyJobs(): Promise<VideoJob[]> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/my-jobs", { headers: authHeaders });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to load your videos");
  }
  return data.jobs ?? [];
}

/**
 * Subscribe to live job updates via Server-Sent Events, with automatic polling fallback
 * if the SSE connection drops during a long render.
 */
export function subscribeToJob(
  jobId: string,
  onUpdate: (job: VideoJob) => void,
): () => void {
  let closed = false;
  let pollTimer: number | null = null;
  let es: EventSource | null = null;

  const stop = () => {
    closed = true;
    if (es) {
      es.close();
      es = null;
    }
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPollingFallback = () => {
    if (closed || pollTimer !== null) return;
    pollTimer = window.setInterval(async () => {
      if (closed) return;
      try {
        const job = await fetchJob(jobId);
        onUpdate(job);
        if (job.status === "completed" || job.status === "failed") {
          stop();
        }
      } catch {
        // retry on next tick
      }
    }, 4000);
  };

  try {
    es = new EventSource(`/api/jobs/${jobId}/events`);
    es.onmessage = (event) => {
      if (closed) return;
      try {
        const job = JSON.parse(event.data) as VideoJob;
        onUpdate(job);
        if (job.status === "completed" || job.status === "failed") {
          stop();
        }
      } catch {
        // ignore malformed event
      }
    };
    es.onerror = () => {
      if (es) {
        es.close();
        es = null;
      }
      startPollingFallback();
    };
  } catch {
    startPollingFallback();
  }

  return stop;
}
