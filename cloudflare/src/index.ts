import serverPkg from "../../server/package.json";
import santaScriptPromptTemplate from "../../prompts/llm-santa-script.md";
import scenesConfig from "../../prompts/scenes.json";
import { handleAdminRequest } from "./admin";
import { handleSupabaseSendEmailHook } from "./authEmailHook";
import {
  handleSupportConfig,
  handleSupportSubmit,
  handleSupportTickets,
} from "./support";
import {
  createStripeCheckoutSession,
  extractPaymentIntentAndCharge,
  retrieveStripeCheckoutSession,
  verifyStripeWebhookSignature,
  type StripeCheckoutSession,
  type StripeEvent,
} from "./stripe";

interface WorkerEnv extends Env {
  ADMIN_EMAILS?: string;
  R2_PUBLIC_BASE_URL?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_SUPPORT_TOKEN?: string;
  GITHUB_TOKEN?: string;
  GITHUB_BRANCH?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  SUPABASE_SEND_EMAIL_HOOK_SECRET?: string;
}

type DurationMode = "15s" | "30s";
type DbJobStatus = "queued" | "processing" | "uploading" | "completed" | "failed";

const VALID_SCENE_IDS = scenesConfig.scenes.map((s) => s.id);
const DEFAULT_SCENE_ID = scenesConfig.defaultSceneId || VALID_SCENE_IDS[0] || "fireplace_cabin";

function resolveSceneId(requested?: unknown): string {
  if (typeof requested === "string" && VALID_SCENE_IDS.includes(requested)) {
    return requested;
  }
  if (!requested || requested === "random") {
    const idx = Math.floor(Math.random() * VALID_SCENE_IDS.length);
    return VALID_SCENE_IDS[idx] || DEFAULT_SCENE_ID;
  }
  return DEFAULT_SCENE_ID;
}

interface SantaVideoJobRow {
  id: string;
  user_id: string;
  notify_email: string;
  provider: string;
  status: DbJobStatus;
  stage: string;
  progress: number;
  child_name: string;
  duration_mode: DurationMode;
  payload?: { sceneId?: string } | null;
  r2_key: string | null;
  video_url: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface VerifiedUser {
  id: string;
  email: string;
}

interface OptionalUser {
  id: string;
  email: string | null;
  isAnonymous: boolean;
}

interface EnqueueWithCreditResult {
  ok: boolean;
  deduplicated?: boolean;
  code?: string;
  error?: string;
  job?: SantaVideoJobRow;
  balanceCents?: number;
  costCents?: number;
}

interface RedeemCouponResult {
  ok: boolean;
  code?: string;
  error?: string;
  amountCents?: number;
  balanceCents?: number;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function mapDbStatus(status: DbJobStatus): "queued" | "running" | "completed" | "failed" {
  if (status === "processing" || status === "uploading") return "running";
  return status;
}

function rowToVideoJob(row: SantaVideoJobRow, env: WorkerEnv) {
  let videoUrl = row.video_url ?? undefined;
  if (row.status === "completed" && row.r2_key) {
    if (env.R2_PUBLIC_BASE_URL) {
      videoUrl = `${env.R2_PUBLIC_BASE_URL.replace(/\/+$/, "")}/${row.r2_key.replace(/^\/+/, "")}`;
    } else {
      // Stream directly from the native R2 binding with full HTTP Range support
      videoUrl = `/api/media/${row.r2_key.replace(/^\/+/, "")}`;
    }
  }

  return {
    id: row.id,
    childName: row.child_name,
    durationMode: row.duration_mode,
    sceneId: row.payload?.sceneId,
    provider: row.provider,
    status: mapDbStatus(row.status),
    stage: row.stage,
    progress: row.progress,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    videoUrl,
    error: row.error_message ?? undefined,
  };
}

function supabaseHeaders(env: WorkerEnv): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
}

async function verifyAuthenticatedUser(
  request: Request,
  env: WorkerEnv,
): Promise<{ ok: true; user: VerifiedUser } | { ok: false; status: number; error: string }> {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: "Please sign in with your email or Google before generating a video.",
    };
  }

  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    return { ok: false, status: 401, error: "Your session expired. Please sign in again." };
  }

  const user = (await res.json()) as {
    id?: string;
    email?: string;
    email_confirmed_at?: string | null;
    is_anonymous?: boolean;
  };
  if (!user.id || !user.email || user.is_anonymous || !user.email_confirmed_at) {
    return {
      ok: false,
      status: 403,
      error: "Please verify your email or continue with Google so we can email you when the video is ready.",
    };
  }

  return { ok: true, user: { id: user.id, email: user.email } };
}

async function resolveOptionalUser(
  request: Request,
  env: WorkerEnv,
): Promise<OptionalUser | null> {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return null;

  try {
    const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as {
      id?: string;
      email?: string;
      email_confirmed_at?: string | null;
      is_anonymous?: boolean;
    };
    if (!user.id) return null;
    return {
      id: user.id,
      email: user.email ?? null,
      isAnonymous: Boolean(user.is_anonymous || !user.email || !user.email_confirmed_at),
    };
  } catch {
    return null;
  }
}

async function handleGetCredits(request: Request, env: WorkerEnv): Promise<Response> {
  const user = await resolveOptionalUser(request, env);
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/santa_get_credit_summary`, {
    method: "POST",
    headers: supabaseHeaders(env),
    body: JSON.stringify({
      p_user_id: user?.id ?? null,
      p_limit: 25,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error(JSON.stringify({ event: "credits_fetch_failed", status: res.status, errText }));
    return json({ error: "Failed to load credit balance" }, 500);
  }

  const summary = (await res.json()) as Record<string, unknown>;
  return json({
    ...summary,
    isAnonymous: user ? user.isAnonymous : true,
    stripeEnabled: Boolean(env.STRIPE_SECRET_KEY?.trim()),
  });
}

async function fetchAllowedTopupCents(env: WorkerEnv): Promise<number[]> {
  try {
    const res = await fetch(
      `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_credit_config?id=eq.1&select=allowed_topup_cents`,
      { headers: supabaseHeaders(env) },
    );
    if (res.ok) {
      const rows = (await res.json()) as Array<{ allowed_topup_cents?: number[] }>;
      const list = rows[0]?.allowed_topup_cents;
      if (Array.isArray(list) && list.length > 0) return list;
    }
  } catch {
    // fallback below
  }
  return [1000, 2500, 5000, 10000];
}

async function recordStripeSessionTopup(
  env: WorkerEnv,
  session: StripeCheckoutSession,
  fallbackUser?: { id: string; email: string },
): Promise<{
  ok: boolean;
  alreadyRecorded?: boolean;
  paymentId?: string;
  amountCents?: number;
  balanceCents?: number;
  paidBalanceCents?: number;
  error?: string;
}> {
  const userId = session.metadata?.user_id || session.client_reference_id || fallbackUser?.id || "";
  const userEmail =
    session.metadata?.user_email ||
    session.customer_email ||
    session.customer_details?.email ||
    fallbackUser?.email ||
    "";
  // Credit the pre-tax subtotal (not amount_total, which includes sales tax/VAT
  // collected and remitted by Stripe Managed Payments).
  const metadataAmountCents = Number(session.metadata?.amount_cents || 0);
  const amountCents =
    typeof session.amount_subtotal === "number" && session.amount_subtotal > 0
      ? session.amount_subtotal
      : Number.isFinite(metadataAmountCents) && metadataAmountCents > 0
        ? metadataAmountCents
        : typeof session.amount_total === "number" && session.amount_total > 0
          ? session.amount_total
          : 0;

  if (!userId || !Number.isFinite(amountCents) || amountCents <= 0) {
    return { ok: false, error: "Invalid Stripe session metadata or amount." };
  }

  const { paymentIntentId, chargeId } = extractPaymentIntentAndCharge(session);

  const rpcRes = await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/santa_record_stripe_topup`,
    {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        p_user_id: userId,
        p_user_email: userEmail || null,
        p_amount_cents: Math.round(amountCents),
        p_session_id: session.id,
        p_payment_intent_id: paymentIntentId,
        p_charge_id: chargeId,
        p_currency: session.currency || "usd",
      }),
    },
  );

  if (!rpcRes.ok) {
    const errText = await rpcRes.text().catch(() => "");
    console.error(
      JSON.stringify({ event: "stripe_topup_rpc_failed", status: rpcRes.status, errText }),
    );
    return { ok: false, error: "Failed to record Stripe top-up in wallet." };
  }

  return (await rpcRes.json()) as {
    ok: boolean;
    alreadyRecorded?: boolean;
    paymentId?: string;
    amountCents?: number;
    balanceCents?: number;
    paidBalanceCents?: number;
    error?: string;
  };
}

async function handleStripeCheckout(request: Request, env: WorkerEnv): Promise<Response> {
  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    return json({ error: "Credit card top-ups are not configured yet." }, 503);
  }

  const auth = await verifyAuthenticatedUser(request, env);
  if (!auth.ok) {
    return json(
      {
        error:
          auth.status === 403
            ? "Please add your email or sign in with Google before topping up with a card."
            : auth.error,
        code: "AUTH_REQUIRED",
      },
      auth.status,
    );
  }

  let body: { amountCents?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const amountCents = typeof body.amountCents === "number" ? Math.round(body.amountCents) : 0;
  const allowed = await fetchAllowedTopupCents(env);
  if (!allowed.includes(amountCents)) {
    return json(
      { error: "Please choose one of the supported top-up amounts." },
      400,
    );
  }

  try {
    const origin = new URL(request.url).origin;
    const session = await createStripeCheckoutSession(secretKey, {
      userId: auth.user.id,
      userEmail: auth.user.email,
      amountCents,
      origin,
    });

    if (!session.url) {
      return json({ error: "Stripe did not return a checkout URL." }, 502);
    }

    return json({ url: session.url, sessionId: session.id });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "stripe_checkout_create_failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return json(
      { error: err instanceof Error ? err.message : "Failed to create Stripe Checkout session" },
      502,
    );
  }
}

async function handleStripeConfirm(request: Request, env: WorkerEnv): Promise<Response> {
  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    return json({ error: "Stripe is not configured." }, 503);
  }

  const auth = await verifyAuthenticatedUser(request, env);
  if (!auth.ok) {
    return json({ error: auth.error, code: "AUTH_REQUIRED" }, auth.status);
  }

  let body: { sessionId?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
  if (!sessionId.startsWith("cs_")) {
    return json({ error: "Invalid Stripe session ID." }, 400);
  }

  try {
    const session = await retrieveStripeCheckoutSession(secretKey, sessionId);
    const ownerId = session.metadata?.user_id || session.client_reference_id;
    if (ownerId && ownerId !== auth.user.id) {
      return json({ error: "This payment session belongs to a different account." }, 403);
    }
    if (session.payment_status !== "paid") {
      return json(
        { error: "Payment is not completed yet.", paymentStatus: session.payment_status },
        409,
      );
    }

    const recorded = await recordStripeSessionTopup(env, session, auth.user);
    if (!recorded.ok) {
      return json({ error: recorded.error || "Failed to credit wallet." }, 500);
    }

    return json(recorded);
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "stripe_confirm_failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return json(
      { error: err instanceof Error ? err.message : "Failed to verify Stripe payment" },
      502,
    );
  }
}

async function handleStripeWebhook(request: Request, env: WorkerEnv): Promise<Response> {
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return json({ error: "Stripe webhook secret is not configured." }, 503);
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get("Stripe-Signature");
  const valid = await verifyStripeWebhookSignature(rawBody, sigHeader, webhookSecret);
  if (!valid) {
    console.warn(JSON.stringify({ event: "stripe_webhook_invalid_signature" }));
    return json({ error: "Invalid Stripe signature" }, 400);
  }

  let event: StripeEvent;
  try {
    event = JSON.parse(rawBody) as StripeEvent;
  } catch {
    return json({ error: "Invalid JSON payload" }, 400);
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as unknown as StripeCheckoutSession;
    if (
      session.metadata?.project === "santa" &&
      session.payment_status === "paid"
    ) {
      const result = await recordStripeSessionTopup(env, session);
      console.log(
        JSON.stringify({
          event: "stripe_webhook_checkout_completed",
          sessionId: session.id,
          ok: result.ok,
          alreadyRecorded: result.alreadyRecorded,
        }),
      );
      if (!result.ok) {
        return json({ error: result.error || "Failed to record top-up" }, 500);
      }
    }
    return json({ received: true });
  }

  if (event.type === "charge.refunded") {
    const charge = event.data.object as {
      id?: string;
      payment_intent?: string | null;
      amount?: number;
      amount_refunded?: number;
      refunds?: { data?: Array<{ id?: string; amount?: number; reason?: string | null }> };
    };
    const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : null;
    if (paymentIntentId) {
      const baseUrl = env.SUPABASE_URL.replace(/\/+$/, "");
      const lookupRes = await fetch(
        `${baseUrl}/rest/v1/santa_stripe_payments?stripe_payment_intent_id=eq.${encodeURIComponent(paymentIntentId)}&select=id,amount_cents,refunded_cents`,
        { headers: supabaseHeaders(env) },
      );
      if (lookupRes.ok) {
        const rows = (await lookupRes.json()) as Array<{
          id: string;
          amount_cents: number;
          refunded_cents: number;
        }>;
        const payment = rows[0];
        const refunds = charge.refunds?.data ?? [];
        if (payment && refunds.length > 0) {
          let remainingPaymentCents = Math.max(0, payment.amount_cents - payment.refunded_cents);
          const chargeTotalCents =
            typeof charge.amount === "number" && charge.amount > 0 ? charge.amount : 0;
          const isFullyRefundedInStripe =
            chargeTotalCents > 0 &&
            typeof charge.amount_refunded === "number" &&
            charge.amount_refunded >= chargeTotalCents;

          for (const rf of refunds) {
            if (!rf.id || typeof rf.amount !== "number" || rf.amount <= 0) continue;
            if (remainingPaymentCents <= 0) break;

            // Convert Stripe's tax-inclusive refund amount back into pre-tax credit cents
            // so Managed Payments tax (e.g. $11.30 refund on a $10.00 top-up) doesn't exceed
            // santa_stripe_payments.amount_cents.
            let creditRefundCents: number;
            if (isFullyRefundedInStripe || (chargeTotalCents > 0 && rf.amount >= chargeTotalCents)) {
              creditRefundCents = remainingPaymentCents;
            } else if (chargeTotalCents > payment.amount_cents) {
              creditRefundCents = Math.max(
                1,
                Math.min(
                  remainingPaymentCents,
                  Math.round((rf.amount * payment.amount_cents) / chargeTotalCents),
                ),
              );
            } else {
              creditRefundCents = Math.min(remainingPaymentCents, rf.amount);
            }

            const rpcRes = await fetch(`${baseUrl}/rest/v1/rpc/santa_record_stripe_refund`, {
              method: "POST",
              headers: supabaseHeaders(env),
              body: JSON.stringify({
                p_payment_id: payment.id,
                p_refund_cents: creditRefundCents,
                p_stripe_refund_id: rf.id,
                p_reason: rf.reason || "Synced from Stripe Dashboard",
                p_admin_email: "stripe-webhook",
                p_allow_clamp: true,
              }),
            });

            if (!rpcRes.ok) {
              const errText = await rpcRes.text().catch(() => "");
              console.error(
                JSON.stringify({
                  event: "stripe_webhook_refund_rpc_http_error",
                  paymentId: payment.id,
                  stripeRefundId: rf.id,
                  status: rpcRes.status,
                  errText,
                }),
              );
              continue;
            }

            const rpcData = (await rpcRes.json().catch(() => ({}))) as {
              ok?: boolean;
              alreadyRecorded?: boolean;
              refundedCents?: number;
              code?: string;
              error?: string;
            };

            if (!rpcData.ok) {
              console.error(
                JSON.stringify({
                  event: "stripe_webhook_refund_rpc_rejected",
                  paymentId: payment.id,
                  stripeRefundId: rf.id,
                  creditRefundCents,
                  stripeRefundCents: rf.amount,
                  code: rpcData.code,
                  error: rpcData.error,
                }),
              );
              continue;
            }

            if (!rpcData.alreadyRecorded && typeof rpcData.refundedCents === "number") {
              remainingPaymentCents = Math.max(0, payment.amount_cents - rpcData.refundedCents);
            }
          }
        }
      }
    }
    return json({ received: true });
  }

  return json({ received: true });
}

async function handleRedeemCoupon(request: Request, env: WorkerEnv): Promise<Response> {
  const auth = await verifyAuthenticatedUser(request, env);
  if (!auth.ok) {
    return json(
      {
        error:
          auth.status === 403
            ? "Please add your email or sign in with Google before redeeming a coupon code."
            : auth.error,
        code: "AUTH_REQUIRED",
      },
      auth.status,
    );
  }

  let body: { code?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!/^[A-Z]{6}$/.test(code)) {
    return json(
      { error: "Coupon code must be exactly 6 letters (A-Z).", code: "INVALID_FORMAT" },
      400,
    );
  }

  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/santa_redeem_coupon`, {
    method: "POST",
    headers: supabaseHeaders(env),
    body: JSON.stringify({
      p_user_id: auth.user.id,
      p_code: code,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error(JSON.stringify({ event: "coupon_redeem_failed", status: res.status, errText }));
    return json({ error: "Failed to redeem coupon code" }, 500);
  }

  const result = (await res.json()) as RedeemCouponResult;
  if (!result.ok) {
    return json({ error: result.error || "Invalid coupon code", code: result.code }, 400);
  }

  return json({
    ok: true,
    code: result.code,
    amountCents: result.amountCents,
    balanceCents: result.balanceCents,
  });
}

async function sendQueuedEmail(
  env: WorkerEnv,
  params: { to: string; childName: string; jobId: string; durationMode: DurationMode; origin: string },
): Promise<void> {
  if (!env.DOGGY_EMAIL_USERNAME || !env.DOGGY_EMAIL_API_KEY) return;

  const baseUrl = (env.DOGGY_EMAIL_BASE_URL || "https://mail.doggy.email/api/mail/programmatic").replace(
    /\/+$/,
    "",
  );
  const appBase = (env.APP_BASE_URL || params.origin).replace(/\/+$/, "");
  const watchUrl = `${appBase}/video/${params.jobId}`;

  let sent = false;
  try {
    const res = await fetch(`${baseUrl}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": env.DOGGY_EMAIL_API_KEY,
        "X-Username": env.DOGGY_EMAIL_USERNAME,
      },
      body: JSON.stringify({
        to: params.to,
        subject: `Santa is filming ${params.childName}'s Christmas video!`,
        text: [
          "Ho, ho, ho!",
          "",
          `Santa's elves have received your request and added ${params.childName}'s personalized ${params.durationMode} Christmas video to the North Pole filming queue.`,
          "",
          "You don't need to keep the page open — we'll send you another email with the direct link as soon as it's ready to watch and download.",
          "",
          "You can check the status anytime here:",
          watchUrl,
          "",
          "Warm wishes from the North Pole,",
          "Santa's Video Workshop",
        ].join("\n"),
      }),
    });
    sent = res.ok;
    if (!res.ok) {
      console.error(JSON.stringify({ event: "queued_email_failed", status: res.status, jobId: params.jobId }));
    }
  } catch (err) {
    console.error(JSON.stringify({ event: "queued_email_error", error: String(err), jobId: params.jobId }));
  }

  // Record email delivery status on santa_video_jobs
  await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_video_jobs?id=eq.${encodeURIComponent(params.jobId)}`,
    {
      method: "PATCH",
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        queued_email_status: sent ? "sent" : "failed",
        queued_email_sent_at: sent ? new Date().toISOString() : null,
      }),
    },
  ).catch(() => {});
}

export interface VideoProviderSettings {
  cloudReplicateEnabled: boolean;
  cloudMinimaxEnabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

const DEFAULT_VIDEO_SETTINGS: VideoProviderSettings = {
  cloudReplicateEnabled: true,
  cloudMinimaxEnabled: false,
  updatedBy: null,
  updatedAt: null,
};

export async function fetchVideoProviderSettings(env: {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}): Promise<VideoProviderSettings> {
  try {
    const res = await fetch(
      `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_settings?id=eq.1&limit=1`,
      {
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
        },
      },
    );
    if (!res.ok) return DEFAULT_VIDEO_SETTINGS;
    const rows = (await res.json()) as Array<{
      cloud_replicate_enabled?: boolean;
      cloud_minimax_enabled?: boolean;
      updated_by?: string | null;
      updated_at?: string | null;
    }>;
    const row = rows[0];
    if (!row) return DEFAULT_VIDEO_SETTINGS;
    return {
      cloudReplicateEnabled: Boolean(row.cloud_replicate_enabled),
      cloudMinimaxEnabled: Boolean(row.cloud_minimax_enabled),
      updatedBy: row.updated_by ?? null,
      updatedAt: row.updated_at ?? null,
    };
  } catch {
    return DEFAULT_VIDEO_SETTINGS;
  }
}

export async function triggerGitHubWorker(
  env: { GITHUB_DISPATCH_TOKEN?: string; GITHUB_REPO?: string },
  jobId: string,
): Promise<boolean> {
  if (!env.GITHUB_DISPATCH_TOKEN || !env.GITHUB_REPO) return false;

  try {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        "User-Agent": "santa-workshop-worker",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        event_type: "santa-video-queued",
        client_payload: { job_id: jobId },
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(
        JSON.stringify({
          event: "github_dispatch_failed",
          status: res.status,
          body: body.slice(0, 200),
          jobId,
        }),
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      JSON.stringify({ event: "github_dispatch_error", error: String(err), jobId }),
    );
    return false;
  }
}

function buildSantaSystemPrompt(durationMode: DurationMode): string {
  const lineCount = durationMode === "15s" ? 2 : 4;
  const timingHint =
    durationMode === "15s"
      ? "2 natural spoken lines (~7-8 seconds each, ~15-20 words per line, total ~35 words for a 15-second video)"
      : "4 natural spoken lines (~7-8 seconds each, ~15-22 words per line, total ~65-80 words for a 30-second video)";
  const linesExample =
    lineCount === 2
      ? '["Line 1...", "Line 2..."]'
      : '["Line 1...", "Line 2...", "Line 3...", "Line 4..."]';

  return santaScriptPromptTemplate
    .replaceAll("{{timingHint}}", timingHint)
    .replaceAll("{{linesExample}}", linesExample)
    .trim();
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("LLM did not return a JSON object.");
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
}

async function handleChat(request: Request, env: WorkerEnv): Promise<Response> {
  if (!env.OPENAI_API_KEY) {
    return json({ error: "OPENAI_API_KEY secret is not configured on the Worker." }, 500);
  }

  let body: { messages?: Array<{ role: "user" | "assistant"; text: string }>; durationMode?: DurationMode };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: "messages must be a non-empty array" }, 400);
  }

  const durationMode: DurationMode = body.durationMode === "15s" ? "15s" : "30s";
  const baseUrl = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = env.OPENAI_MODEL || "gpt-4o-mini";

  const llmRes = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      max_tokens: 4096,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: buildSantaSystemPrompt(durationMode) },
        ...body.messages.map((m) => ({ role: m.role, content: m.text })),
      ],
    }),
  });

  if (!llmRes.ok) {
    const errText = await llmRes.text().catch(() => "");
    console.error(JSON.stringify({ event: "llm_error", status: llmRes.status, body: errText.slice(0, 300) }));
    return json({ error: `Santa's script writer returned HTTP ${llmRes.status}` }, 502);
  }

  const llmData = (await llmRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = llmData.choices?.[0]?.message?.content?.trim() || "";
  if (!rawText) {
    return json({ error: "LLM returned an empty response." }, 502);
  }

  try {
    const parsed = extractJsonObject(rawText);
    const reply = typeof parsed.reply === "string" ? parsed.reply : rawText;
    const childName = typeof parsed.childName === "string" ? parsed.childName.trim() : "";
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.filter((l): l is string => typeof l === "string" && l.trim().length > 0).map((l) => l.trim())
      : [];

    if (childName && lines.length > 0) {
      return json({ reply, script: { childName, durationMode, lines } });
    }
    return json({ reply, script: null });
  } catch {
    return json({ reply: rawText, script: null });
  }
}

async function handleCreateVideo(
  request: Request,
  env: WorkerEnv,
  ctx: ExecutionContext,
): Promise<Response> {
  const auth = await verifyAuthenticatedUser(request, env);
  if (!auth.ok) {
    return json({ error: auth.error }, auth.status);
  }

  let body: {
    childName?: string;
    lines?: string[];
    durationMode?: DurationMode;
    sceneId?: string;
    idempotencyKey?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const childName = typeof body.childName === "string" ? body.childName.trim() : "";
  const lines = Array.isArray(body.lines)
    ? body.lines.filter((l): l is string => typeof l === "string" && l.trim().length > 0).map((l) => l.trim())
    : [];
  const durationMode: DurationMode = body.durationMode === "15s" ? "15s" : "30s";
  const sceneId = resolveSceneId(body.sceneId);
  const rawIdempotencyKey =
    request.headers.get("Idempotency-Key") ??
    (typeof body.idempotencyKey === "string" ? body.idempotencyKey : "");
  const idempotencyKey = rawIdempotencyKey.trim().slice(0, 128) || null;

  if (!childName || lines.length === 0 || lines.length > 6) {
    return json({ error: "Invalid video request: childName and 1-6 script lines are required." }, 400);
  }

  const rpcRes = await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/rpc/santa_enqueue_video_with_credit`,
    {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        p_user_id: auth.user.id,
        p_notify_email: auth.user.email,
        p_provider: env.JOB_TARGET_PROVIDER || "any",
        p_child_name: childName,
        p_duration_mode: durationMode,
        p_payload: { childName, lines, durationMode, sceneId },
        p_idempotency_key: idempotencyKey,
      }),
    },
  );

  if (!rpcRes.ok) {
    const errText = await rpcRes.text().catch(() => "");
    console.error(JSON.stringify({ event: "enqueue_failed", status: rpcRes.status, errText }));
    return json({ error: "Failed to enqueue video job" }, 500);
  }

  const result = (await rpcRes.json()) as EnqueueWithCreditResult;
  if (!result.ok) {
    const status = result.code === "INSUFFICIENT_CREDITS" ? 402 : 400;
    return json(
      {
        error: result.error || "Not enough credits to generate this video.",
        code: result.code,
        balanceCents: result.balanceCents,
        costCents: result.costCents,
      },
      status,
    );
  }

  const row = result.job;
  if (!row) {
    return json({ error: "Failed to enqueue video job" }, 500);
  }

  if (result.deduplicated) {
    return json(
      {
        job: rowToVideoJob(row, env),
        balanceCents: result.balanceCents,
        costCents: 0,
        deduplicated: true,
      },
      200,
    );
  }

  const origin = new URL(request.url).origin;
  const providerSettings = await fetchVideoProviderSettings(env);
  const cloudEnabled =
    providerSettings.cloudReplicateEnabled || providerSettings.cloudMinimaxEnabled;

  const backgroundTasks: Array<Promise<unknown>> = [
    sendQueuedEmail(env, {
      to: auth.user.email,
      childName,
      jobId: row.id,
      durationMode,
      origin,
    }),
  ];
  if (cloudEnabled) {
    backgroundTasks.push(triggerGitHubWorker(env, row.id));
  }
  ctx.waitUntil(Promise.all(backgroundTasks));

  return json(
    {
      job: rowToVideoJob(row, env),
      balanceCents: result.balanceCents,
      costCents: result.costCents,
    },
    202,
  );
}

async function handleGetJob(jobId: string, env: WorkerEnv): Promise<Response> {
  const res = await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_video_jobs?id=eq.${encodeURIComponent(jobId)}&limit=1`,
    { headers: supabaseHeaders(env) },
  );

  if (!res.ok) {
    return json({ error: "Job not found" }, 404);
  }

  const rows = (await res.json()) as SantaVideoJobRow[];
  const row = rows[0];
  if (!row) {
    return json({ error: "Job not found" }, 404);
  }

  return json({ job: rowToVideoJob(row, env) });
}

async function handleMyJobs(request: Request, env: WorkerEnv): Promise<Response> {
  const auth = await verifyAuthenticatedUser(request, env);
  if (!auth.ok) {
    return json({ error: auth.error }, auth.status);
  }

  const res = await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_video_jobs?user_id=eq.${encodeURIComponent(auth.user.id)}&order=created_at.desc&limit=20`,
    { headers: supabaseHeaders(env) },
  );

  if (!res.ok) {
    return json({ error: "Failed to fetch your videos" }, 500);
  }

  const rows = (await res.json()) as SantaVideoJobRow[];
  return json({ jobs: rows.map((r) => rowToVideoJob(r, env)) });
}

async function handleR2Media(request: Request, r2Key: string, env: WorkerEnv): Promise<Response> {
  const cleanKey = decodeURIComponent(r2Key).replace(/^\/+/, "");
  if (!cleanKey || cleanKey.includes("..")) {
    return new Response("Invalid media key", { status: 400 });
  }

  const rangeHeader = request.headers.get("Range");

  if (request.method === "HEAD") {
    const head = await env.SANTA_BUCKET.head(cleanKey);
    if (!head) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    head.writeHttpMetadata(headers);
    headers.set("ETag", head.httpEtag);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Length", String(head.size));
    return new Response(null, { status: 200, headers });
  }

  let object: R2ObjectBody | null;
  let rangeStart = 0;
  let rangeEnd: number | undefined;
  let isPartial = false;

  if (rangeHeader && rangeHeader.startsWith("bytes=")) {
    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Number(match[2]) : undefined;
      rangeStart = start;
      rangeEnd = end;
      isPartial = true;
      object = await env.SANTA_BUCKET.get(cleanKey, {
        range: end !== undefined ? { offset: start, length: end - start + 1 } : { offset: start },
      });
    } else {
      object = await env.SANTA_BUCKET.get(cleanKey);
    }
  } else {
    object = await env.SANTA_BUCKET.get(cleanKey);
  }

  if (!object) {
    return new Response("Video not found", { status: 404 });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "video/mp4");
  }
  headers.set("ETag", object.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");

  if (isPartial) {
    const end = rangeEnd !== undefined ? Math.min(rangeEnd, object.size - 1) : object.size - 1;
    const contentLength = Math.max(0, end - rangeStart + 1);
    headers.set("Content-Range", `bytes ${rangeStart}-${end}/${object.size}`);
    headers.set("Content-Length", String(contentLength));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set("Content-Length", String(object.size));
  return new Response(object.body, { status: 200, headers });
}

const ALLOWED_SAMPLE_VIDEO_IDS = new Set([
  "fireplace_cabin",
  "cookie_kitchen",
  "northern_lights",
  "toy_workshop",
  "reindeer_stable",
  "mailroom_globe",
]);

async function handleSampleVideoClick(
  request: Request,
  env: WorkerEnv,
  ctx: ExecutionContext,
): Promise<Response> {
  let body: { videoId?: unknown; source?: unknown };
  try {
    body = (await request.json()) as { videoId?: unknown; source?: unknown };
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const videoId = typeof body.videoId === "string" ? body.videoId.trim() : "";
  if (!ALLOWED_SAMPLE_VIDEO_IDS.has(videoId)) {
    return json({ error: "Invalid videoId" }, 400);
  }

  const source = body.source === "scene_picker" ? "scene_picker" : "chat_starter";

  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const authHeader = request.headers.get("Authorization") || "";
    ctx.waitUntil(
      (async () => {
        try {
          let userId: string | null = null;
          if (authHeader.startsWith("Bearer ")) {
            const user = await resolveOptionalUser(request, env);
            userId = user?.id ?? null;
          }
          const res = await fetch(
            `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_sample_video_clicks`,
            {
              method: "POST",
              headers: {
                ...supabaseHeaders(env),
                Prefer: "return=minimal",
              },
              body: JSON.stringify({
                video_id: videoId,
                source,
                user_id: userId,
              }),
            },
          );
          if (!res.ok) {
            const detail = await res.text().catch(() => "");
            console.warn(
              `[sample-video-click] Supabase insert failed (${res.status}): ${detail.slice(0, 200)}`,
            );
          }
        } catch (err) {
          console.warn("[sample-video-click] Failed to record click:", err);
        }
      })(),
    );
  }

  return json({ ok: true }, 202);
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, runtime: "cloudflare-workers" });
    }

    if (pathname === "/api/config" && request.method === "GET") {
      const providerSettings = await fetchVideoProviderSettings(env);
      let activeProvider = "comfyui";
      let activeDisplayName = "Local GPU Queue (ComfyUI)";
      if (providerSettings.cloudReplicateEnabled && providerSettings.cloudMinimaxEnabled) {
        activeProvider = "replicate+minimax";
        activeDisplayName = "Cloud Queue (Replicate -> MiniMax failover)";
      } else if (providerSettings.cloudReplicateEnabled) {
        activeProvider = "replicate";
        activeDisplayName = "Cloud Queue (Replicate)";
      } else if (providerSettings.cloudMinimaxEnabled) {
        activeProvider = "minimax";
        activeDisplayName = "Cloud Queue (MiniMax)";
      }

      return json({
        version: serverPkg.version,
        llm: {
          provider: "openai-compat",
          model: env.OPENAI_MODEL || "gemini-2.5-flash",
        },
        video: {
          provider: activeProvider,
          displayName: activeDisplayName,
        },
        postprocess: {
          outroEnabled: true,
          bgmEnabled: true,
        },
        queue: {
          mode: "supabase",
          emailEnabled: Boolean(env.DOGGY_EMAIL_USERNAME && env.DOGGY_EMAIL_API_KEY),
        },
      });
    }

    if (pathname.startsWith("/api/admin")) {
      const adminRes = await handleAdminRequest(request, pathname, env);
      if (adminRes) return adminRes;
    }

    if (pathname === "/api/support/config" && request.method === "GET") {
      return handleSupportConfig(env);
    }

    if (pathname === "/api/support/tickets" && request.method === "GET") {
      return handleSupportTickets(request, env);
    }

    if (pathname === "/api/support" && request.method === "POST") {
      return handleSupportSubmit(request, env);
    }

    if (pathname === "/api/events/sample-video" && request.method === "POST") {
      return handleSampleVideoClick(request, env, ctx);
    }

    if (pathname === "/api/santa-avatar" && request.method === "GET") {
      return env.ASSETS.fetch(new URL("/santa-avatar.jpg", request.url));
    }

    if (pathname === "/api/chat" && request.method === "POST") {
      return handleChat(request, env);
    }

    if (pathname === "/api/credits" && request.method === "GET") {
      return handleGetCredits(request, env);
    }

    if (pathname === "/api/coupons/redeem" && request.method === "POST") {
      return handleRedeemCoupon(request, env);
    }

    if (pathname === "/api/stripe/checkout" && request.method === "POST") {
      return handleStripeCheckout(request, env);
    }

    if (pathname === "/api/stripe/confirm" && request.method === "POST") {
      return handleStripeConfirm(request, env);
    }

    if (pathname === "/api/auth/send-email-hook" && request.method === "POST") {
      return handleSupabaseSendEmailHook(request, env);
    }

    if (pathname === "/api/stripe/webhook" && request.method === "POST") {
      return handleStripeWebhook(request, env);
    }

    if (pathname === "/api/videos" && request.method === "POST") {
      return handleCreateVideo(request, env, ctx);
    }

    if (pathname === "/api/my-jobs" && request.method === "GET") {
      return handleMyJobs(request, env);
    }

    const jobEventsMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/events$/);
    if (jobEventsMatch && request.method === "GET") {
      // Client automatically falls back to clean 4s polling on GET /api/jobs/:id
      return json({ error: "Use polling on /api/jobs/:id" }, 501);
    }

    const jobMatch = pathname.match(/^\/api\/jobs\/([^/]+)$/);
    if (jobMatch && request.method === "GET") {
      return handleGetJob(decodeURIComponent(jobMatch[1]), env);
    }

    if (pathname.startsWith("/api/media/") && (request.method === "GET" || request.method === "HEAD")) {
      return handleR2Media(request, pathname.slice("/api/media/".length), env);
    }

    // All non-API routes serve the Vite React SPA static assets
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<WorkerEnv>;
