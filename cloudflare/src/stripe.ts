/**
 * Lightweight Stripe REST API + Webhook signature helper for Cloudflare Workers
 * (uses native fetch + Web Crypto API — zero Node.js dependencies).
 */

const STRIPE_API_BASE = "https://api.stripe.com/v1";

export interface StripeCheckoutSession {
  id: string;
  url: string | null;
  status: string | null;
  payment_status: "paid" | "unpaid" | "no_payment_required" | string;
  amount_subtotal: number | null;
  amount_total: number | null;
  currency: string | null;
  customer_email: string | null;
  customer_details?: { email?: string | null } | null;
  client_reference_id: string | null;
  payment_intent:
    | string
    | {
        id: string;
        latest_charge?: string | { id: string } | null;
      }
    | null;
  metadata?: Record<string, string> | null;
}

export interface StripePaymentIntentObject {
  id: string;
  amount: number;
  amount_received?: number;
  currency: string;
  status: string;
}

export interface StripeRefundObject {
  id: string;
  amount: number;
  currency: string;
  status: string;
  payment_intent: string | null;
  charge: string | null;
  reason: string | null;
}

export interface StripeEvent {
  id: string;
  type: string;
  data: {
    object: Record<string, unknown>;
  };
}

interface StripeErrorResponse {
  error?: {
    message?: string;
    type?: string;
    code?: string;
  };
}

function encodeFormBody(entries: Array<[string, string]>): string {
  const params = new URLSearchParams();
  for (const [k, v] of entries) {
    params.append(k, v);
  }
  return params.toString();
}

async function stripeRequest<T>(
  secretKey: string,
  method: "GET" | "POST",
  path: string,
  formEntries?: Array<[string, string]>,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
    ...extraHeaders,
  };
  let body: string | undefined;
  if (formEntries && method === "POST") {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = encodeFormBody(formEntries);
  }

  const res = await fetch(`${STRIPE_API_BASE}${path}`, {
    method,
    headers,
    body,
  });

  const data = (await res.json().catch(() => ({}))) as T & StripeErrorResponse;
  if (!res.ok) {
    const msg = data?.error?.message || `Stripe API error (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export async function createStripeCheckoutSession(
  secretKey: string,
  params: {
    userId: string;
    userEmail: string;
    amountCents: number;
    origin: string;
    taxCode?: string;
  },
): Promise<StripeCheckoutSession> {
  const dollars = (params.amountCents / 100).toFixed(2);
  const cleanOrigin = params.origin.replace(/\/+$/, "");
  // Stripe Managed Payments requires an eligible digital product tax code.
  // txcd_10103000 = Software as a service (SaaS) - personal use.
  const taxCode = params.taxCode || "txcd_10103000";

  return stripeRequest<StripeCheckoutSession>(secretKey, "POST", "/checkout/sessions", [
    ["mode", "payment"],
    ["line_items[0][price_data][currency]", "usd"],
    ["line_items[0][price_data][unit_amount]", String(params.amountCents)],
    [
      "line_items[0][price_data][product_data][name]",
      `Santa's Workshop Credits ($${dollars})`,
    ],
    [
      "line_items[0][price_data][product_data][description]",
      "Prepaid credits for personalized Santa video messages.",
    ],
    ["line_items[0][price_data][product_data][tax_code]", taxCode],
    ["line_items[0][quantity]", "1"],
    ["customer_email", params.userEmail],
    ["client_reference_id", params.userId],
    ["metadata[project]", "santa"],
    ["metadata[user_id]", params.userId],
    ["metadata[user_email]", params.userEmail],
    ["metadata[amount_cents]", String(params.amountCents)],
    ["payment_intent_data[metadata][project]", "santa"],
    ["payment_intent_data[metadata][user_id]", params.userId],
    ["payment_intent_data[metadata][amount_cents]", String(params.amountCents)],
    ["success_url", `${cleanOrigin}/?topup=success&session_id={CHECKOUT_SESSION_ID}`],
    ["cancel_url", `${cleanOrigin}/?topup=cancelled`],
  ]);
}

export async function retrieveStripeCheckoutSession(
  secretKey: string,
  sessionId: string,
): Promise<StripeCheckoutSession> {
  return stripeRequest<StripeCheckoutSession>(
    secretKey,
    "GET",
    `/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=payment_intent`,
  );
}

export async function retrieveStripePaymentIntent(
  secretKey: string,
  paymentIntentId: string,
): Promise<StripePaymentIntentObject> {
  return stripeRequest<StripePaymentIntentObject>(
    secretKey,
    "GET",
    `/payment_intents/${encodeURIComponent(paymentIntentId)}`,
  );
}

export async function createStripeRefund(
  secretKey: string,
  params: {
    paymentIntentId: string;
    /** Omit to refund the full remaining charge (including any Managed Payments tax). */
    amountCents?: number;
    reason?: string;
    adminEmail?: string;
    paymentId: string;
    idempotencyKey?: string;
  },
): Promise<StripeRefundObject> {
  const entries: Array<[string, string]> = [
    ["payment_intent", params.paymentIntentId],
    ["metadata[project]", "santa"],
    ["metadata[payment_id]", params.paymentId],
  ];
  if (typeof params.amountCents === "number" && params.amountCents > 0) {
    entries.push(["amount", String(params.amountCents)]);
  }

  // Stripe only accepts specific enum values for `reason`; store freeform reason in metadata
  if (params.reason) {
    const normalized = params.reason.trim();
    if (
      normalized === "duplicate" ||
      normalized === "fraudulent" ||
      normalized === "requested_by_customer"
    ) {
      entries.push(["reason", normalized]);
    } else {
      entries.push(["reason", "requested_by_customer"]);
    }
    entries.push(["metadata[admin_reason]", normalized.slice(0, 450)]);
  }
  if (params.adminEmail) {
    entries.push(["metadata[admin_email]", params.adminEmail]);
  }

  const extraHeaders: Record<string, string> = {};
  if (params.idempotencyKey) {
    extraHeaders["Idempotency-Key"] = params.idempotencyKey;
  }

  return stripeRequest<StripeRefundObject>(
    secretKey,
    "POST",
    "/refunds",
    entries,
    extraHeaders,
  );
}

export function extractPaymentIntentAndCharge(session: StripeCheckoutSession): {
  paymentIntentId: string | null;
  chargeId: string | null;
} {
  if (!session.payment_intent) {
    return { paymentIntentId: null, chargeId: null };
  }
  if (typeof session.payment_intent === "string") {
    return { paymentIntentId: session.payment_intent, chargeId: null };
  }
  const latestCharge = session.payment_intent.latest_charge;
  const chargeId =
    typeof latestCharge === "string"
      ? latestCharge
      : latestCharge && typeof latestCharge === "object" && typeof latestCharge.id === "string"
        ? latestCharge.id
        : null;
  return {
    paymentIntentId: session.payment_intent.id || null,
    chargeId,
  };
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies Stripe-Signature header using HMAC-SHA256 via Web Crypto API.
 * Enforces a 5-minute timestamp tolerance to prevent replay attacks.
 */
export async function verifyStripeWebhookSignature(
  rawBody: string,
  sigHeader: string | null,
  webhookSecret: string,
  toleranceSeconds = 300,
): Promise<boolean> {
  if (!sigHeader || !webhookSecret) return false;

  let timestamp = "";
  const v1Signatures: string[] = [];

  for (const part of sigHeader.split(",")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === "t") timestamp = val;
    if (key === "v1") v1Signatures.push(val);
  }

  if (!timestamp || v1Signatures.length === 0) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > toleranceSeconds) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(webhookSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signedPayload = `${timestamp}.${rawBody}`;
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(signedPayload));
  const expectedHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return v1Signatures.some((sig) => constantTimeHexEqual(sig.toLowerCase(), expectedHex));
}
