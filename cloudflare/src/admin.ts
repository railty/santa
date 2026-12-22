import { fetchVideoProviderSettings, triggerGitHubWorker } from "./index";
import { createStripeRefund, retrieveStripePaymentIntent } from "./stripe";

export interface AdminEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ADMIN_EMAILS?: string;
  R2_PUBLIC_BASE_URL?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_REPO?: string;
  STRIPE_SECRET_KEY?: string;
}

interface StripePaymentRow {
  id: string;
  user_id: string;
  user_email: string | null;
  stripe_session_id: string;
  stripe_payment_intent_id: string | null;
  stripe_charge_id: string | null;
  amount_cents: number;
  refunded_cents: number;
  currency: string;
  status: "completed" | "partially_refunded" | "refunded";
  last_refund_id: string | null;
  last_refund_reason: string | null;
  last_refunded_by: string | null;
  last_refunded_at: string | null;
  created_at: string;
  updated_at: string;
}

interface WalletBalanceRow {
  user_id: string;
  balance_cents: number;
  paid_balance_cents: number;
}

interface VerifiedAdmin {
  id: string;
  email: string;
}

interface CouponRow {
  id: string;
  code: string;
  amount_cents: number;
  max_redemptions: number;
  redemption_count: number;
  is_active: boolean;
  note: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CouponRedemptionRow {
  id: string;
  coupon_id: string;
  user_id: string;
  code: string;
  amount_cents: number;
  redeemed_at: string;
}

interface AdminVideoJobRow {
  id: string;
  user_id: string;
  notify_email: string;
  provider: string;
  status: "queued" | "processing" | "uploading" | "completed" | "failed";
  stage: string;
  progress: number;
  child_name: string;
  duration_mode: "15s" | "30s";
  payload?: Record<string, unknown> | null;
  r2_key: string | null;
  video_url: string | null;
  attempts: number;
  max_attempts: number;
  locked_by: string | null;
  heartbeat_at: string | null;
  next_retry_at: string | null;
  error_message: string | null;
  cost_cents: number;
  refunded_at: string | null;
  queued_email_status: string;
  ready_email_status: string;
  failed_email_status: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

interface AdminConversationRow {
  id: string;
  project: string;
  user_id: string;
  title: string;
  preview: string | null;
  messages?: unknown;
  metadata: Record<string, unknown> | null;
  pinned: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_DOLLARS = new Set([10, 25, 50, 100]);
// Excludes ambiguous letters I and O for easier reading/typing
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function supabaseHeaders(env: AdminEnv): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
}

function parseAdminEmails(raw?: string): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(/[,;\s]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
}

function generate6LetterCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

async function verifyAdminUser(
  request: Request,
  env: AdminEnv,
): Promise<{ ok: true; admin: VerifiedAdmin } | { ok: false; status: number; error: string }> {
  const allowlist = parseAdminEmails(env.ADMIN_EMAILS);
  if (allowlist.size === 0) {
    return {
      ok: false,
      status: 403,
      error: "Admin access is not configured (ADMIN_EMAILS secret is empty).",
    };
  }

  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return { ok: false, status: 401, error: "Sign in required to access admin." };
  }

  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    return { ok: false, status: 401, error: "Session expired. Please sign in again." };
  }

  const data = (await res.json()) as {
    id?: string;
    email?: string | null;
    is_anonymous?: boolean;
  };

  const email = data.email?.trim().toLowerCase() ?? "";
  if (!data.id || !email || data.is_anonymous) {
    return { ok: false, status: 403, error: "Admin access requires a signed-in email account." };
  }

  if (!allowlist.has(email)) {
    return { ok: false, status: 403, error: "Your account is not authorized for admin access." };
  }

  return { ok: true, admin: { id: data.id, email } };
}

function diffSeconds(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;
  return Math.round((endMs - startMs) / 100) / 10;
}

function mapAdminJob(row: AdminVideoJobRow, env: AdminEnv) {
  let videoUrl = row.video_url ?? undefined;
  if (row.status === "completed" && row.r2_key) {
    if (env.R2_PUBLIC_BASE_URL) {
      videoUrl = `${env.R2_PUBLIC_BASE_URL.replace(/\/+$/, "")}/${row.r2_key.replace(/^\/+/, "")}`;
    } else {
      videoUrl = `/api/media/${row.r2_key.replace(/^\/+/, "")}`;
    }
  }

  const nowIso = new Date().toISOString();
  const isActive = row.status === "processing" || row.status === "uploading";
  const isQueued = row.status === "queued";

  const waitSec = row.started_at
    ? diffSeconds(row.created_at, row.started_at)
    : isQueued
      ? diffSeconds(row.created_at, nowIso)
      : null;

  const runSec = row.started_at
    ? row.completed_at
      ? diffSeconds(row.started_at, row.completed_at)
      : isActive
        ? diffSeconds(row.started_at, nowIso)
        : row.status === "failed"
          ? diffSeconds(row.started_at, row.updated_at)
          : null
    : null;

  const totalSec = row.completed_at
    ? diffSeconds(row.created_at, row.completed_at)
    : isActive || isQueued
      ? diffSeconds(row.created_at, nowIso)
      : row.status === "failed"
        ? diffSeconds(row.created_at, row.updated_at)
        : null;

  return {
    id: row.id,
    userId: row.user_id,
    notifyEmail: row.notify_email,
    provider: row.provider,
    status: row.status,
    stage: row.stage,
    progress: row.progress,
    childName: row.child_name,
    durationMode: row.duration_mode,
    payload: row.payload ?? undefined,
    videoUrl,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    lockedBy: row.locked_by,
    heartbeatAt: row.heartbeat_at,
    nextRetryAt: row.next_retry_at,
    errorMessage: row.error_message,
    costCents: row.cost_cents,
    refundedAt: row.refunded_at,
    queuedEmailStatus: row.queued_email_status,
    readyEmailStatus: row.ready_email_status,
    failedEmailStatus: row.failed_email_status,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
    waitSec,
    runSec,
    totalSec,
  };
}

export async function handleAdminRequest(
  request: Request,
  pathname: string,
  env: AdminEnv,
): Promise<Response | null> {
  if (!pathname.startsWith("/api/admin")) {
    return null;
  }

  const auth = await verifyAdminUser(request, env);
  if (!auth.ok) {
    return json({ error: auth.error }, auth.status);
  }

  const baseUrl = env.SUPABASE_URL.replace(/\/+$/, "");

  // GET /api/admin/me
  if (pathname === "/api/admin/me" && request.method === "GET") {
    return json({ ok: true, email: auth.admin.email });
  }

  // GET /api/admin/overview
  if (pathname === "/api/admin/overview" && request.method === "GET") {
    const res = await fetch(`${baseUrl}/rest/v1/rpc/santa_admin_overview`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({}),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return json(
        {
          error: `Failed to load admin overview (${res.status}). Ensure migration 005_admin_stats_rpc.sql is applied.`,
          detail: detail.slice(0, 300),
        },
        500,
      );
    }

    const overview = await res.json();
    return json({ overview, adminEmail: auth.admin.email });
  }

  // GET /api/admin/users
  if (pathname === "/api/admin/users" && request.method === "GET") {
    const res = await fetch(`${baseUrl}/rest/v1/rpc/santa_admin_registered_users`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({}),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return json(
        {
          error: `Failed to load registered users (${res.status}). Ensure migration 009_admin_registered_users_rpc.sql is applied.`,
          detail: detail.slice(0, 300),
        },
        500,
      );
    }

    const users = await res.json();
    return json({ users: Array.isArray(users) ? users : [] });
  }

  // GET /api/admin/users/:userId/chats/:chatId
  const userChatMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/chats\/([^/]+)$/);
  if (userChatMatch && request.method === "GET") {
    const userId = decodeURIComponent(userChatMatch[1]).trim();
    const chatId = decodeURIComponent(userChatMatch[2]).trim();
    if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(chatId)) {
      return json({ error: "Invalid user or chat ID." }, 400);
    }

    const res = await fetch(
      `${baseUrl}/rest/v1/app_conversations?id=eq.${encodeURIComponent(chatId)}&user_id=eq.${encodeURIComponent(userId)}&project=eq.santa&select=id,project,user_id,title,preview,messages,metadata,pinned,archived_at,created_at,updated_at&limit=1`,
      { headers: supabaseHeaders(env) },
    );
    if (!res.ok) {
      return json({ error: "Failed to load conversation." }, 500);
    }
    const rows = (await res.json()) as AdminConversationRow[];
    const row = rows[0];
    if (!row) {
      return json({ error: "Conversation not found." }, 404);
    }

    return json({
      conversation: {
        id: row.id,
        title: row.title,
        preview: row.preview,
        pinned: Boolean(row.pinned),
        archivedAt: row.archived_at,
        metadata: row.metadata ?? {},
        messages: Array.isArray(row.messages) ? row.messages : [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    });
  }

  // GET /api/admin/users/:userId
  const userDetailMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (userDetailMatch && request.method === "GET") {
    const userId = decodeURIComponent(userDetailMatch[1]).trim();
    if (!UUID_REGEX.test(userId)) {
      return json({ error: "Invalid user ID." }, 400);
    }

    const jobSelectCols = [
      "id",
      "user_id",
      "notify_email",
      "provider",
      "status",
      "stage",
      "progress",
      "child_name",
      "duration_mode",
      "payload",
      "r2_key",
      "video_url",
      "attempts",
      "max_attempts",
      "locked_by",
      "heartbeat_at",
      "next_retry_at",
      "error_message",
      "cost_cents",
      "refunded_at",
      "queued_email_status",
      "ready_email_status",
      "failed_email_status",
      "created_at",
      "started_at",
      "completed_at",
      "updated_at",
    ].join(",");

    const [authUserRes, walletRes, convsRes, jobsRes] = await Promise.all([
      fetch(`${baseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        headers: supabaseHeaders(env),
      }),
      fetch(
        `${baseUrl}/rest/v1/santa_credit_wallets?user_id=eq.${encodeURIComponent(userId)}&select=user_id,balance_cents,paid_balance_cents&limit=1`,
        { headers: supabaseHeaders(env) },
      ),
      fetch(
        `${baseUrl}/rest/v1/app_conversations?project=eq.santa&user_id=eq.${encodeURIComponent(userId)}&select=id,project,user_id,title,preview,metadata,pinned,archived_at,created_at,updated_at&order=updated_at.desc&limit=200`,
        { headers: supabaseHeaders(env) },
      ),
      fetch(
        `${baseUrl}/rest/v1/santa_video_jobs?user_id=eq.${encodeURIComponent(userId)}&select=${jobSelectCols}&order=created_at.desc&limit=200`,
        { headers: supabaseHeaders(env) },
      ),
    ]);

    if (authUserRes.status === 404) {
      return json({ error: "User not found." }, 404);
    }
    if (!authUserRes.ok) {
      return json({ error: `Failed to load user (${authUserRes.status}).` }, 500);
    }

    const authUser = (await authUserRes.json()) as {
      id: string;
      email?: string | null;
      is_anonymous?: boolean;
      created_at?: string;
      last_sign_in_at?: string | null;
    };

    const walletRows = walletRes.ok ? ((await walletRes.json()) as WalletBalanceRow[]) : [];
    const wallet = walletRows[0];
    const balanceCents = wallet?.balance_cents ?? 0;
    const paidBalanceCents = wallet?.paid_balance_cents ?? 0;

    const convRows = convsRes.ok ? ((await convsRes.json()) as AdminConversationRow[]) : [];
    const jobRows = jobsRes.ok ? ((await jobsRes.json()) as AdminVideoJobRow[]) : [];

    return json({
      user: {
        id: authUser.id,
        email: authUser.email ?? null,
        isAnonymous: Boolean(authUser.is_anonymous),
        createdAt: authUser.created_at ?? null,
        lastSignInAt: authUser.last_sign_in_at ?? null,
        balanceCents,
        paidBalanceCents,
        promoBalanceCents: Math.max(0, balanceCents - paidBalanceCents),
      },
      conversations: convRows.map((c) => ({
        id: c.id,
        title: c.title,
        preview: c.preview,
        pinned: Boolean(c.pinned),
        archivedAt: c.archived_at,
        metadata: c.metadata ?? {},
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      })),
      jobs: jobRows.map((row) => mapAdminJob(row, env)),
    });
  }

  // GET /api/admin/coupons
  if (pathname === "/api/admin/coupons" && request.method === "GET") {
    const [couponsRes, redemptionsRes] = await Promise.all([
      fetch(`${baseUrl}/rest/v1/santa_coupons?order=created_at.desc&limit=200`, {
        headers: supabaseHeaders(env),
      }),
      fetch(`${baseUrl}/rest/v1/santa_coupon_redemptions?order=redeemed_at.desc&limit=100`, {
        headers: supabaseHeaders(env),
      }),
    ]);

    if (!couponsRes.ok) {
      return json({ error: "Failed to fetch coupons" }, 500);
    }

    const coupons = (await couponsRes.json()) as CouponRow[];
    const redemptions = redemptionsRes.ok
      ? ((await redemptionsRes.json()) as CouponRedemptionRow[])
      : [];

    return json({
      coupons: coupons.map((c) => ({
        id: c.id,
        code: c.code,
        amountCents: c.amount_cents,
        maxRedemptions: c.max_redemptions,
        redemptionCount: c.redemption_count,
        isActive: c.is_active,
        note: c.note,
        expiresAt: c.expires_at,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      })),
      redemptions: redemptions.map((r) => ({
        id: r.id,
        couponId: r.coupon_id,
        userId: r.user_id,
        code: r.code,
        amountCents: r.amount_cents,
        redeemedAt: r.redeemed_at,
      })),
    });
  }

  // POST /api/admin/coupons
  if (pathname === "/api/admin/coupons" && request.method === "POST") {
    let body: {
      amountDollars?: number;
      count?: number;
      customCode?: string;
      maxRedemptions?: number;
      note?: string;
      expiresAt?: string | null;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }

    const amountDollars = Number(body.amountDollars);
    if (!ALLOWED_DOLLARS.has(amountDollars)) {
      return json({ error: "amountDollars must be 10, 25, 50, or 100." }, 400);
    }
    const amountCents = amountDollars * 100;

    const customCode = body.customCode?.trim().toUpperCase() || null;
    if (customCode && !/^[A-Z]{6}$/.test(customCode)) {
      return json({ error: "Custom code must be exactly 6 letters (A-Z)." }, 400);
    }

    const count = customCode ? 1 : Math.floor(Number(body.count ?? 1));
    if (!Number.isFinite(count) || count < 1 || count > 50) {
      return json({ error: "count must be between 1 and 50." }, 400);
    }

    const maxRedemptions = Math.floor(Number(body.maxRedemptions ?? 1));
    if (!Number.isFinite(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 10000) {
      return json({ error: "maxRedemptions must be between 1 and 10000." }, 400);
    }

    const note = body.note?.trim() ? body.note.trim().slice(0, 200) : null;

    let expiresAt: string | null = null;
    if (body.expiresAt && body.expiresAt.trim()) {
      const parsed = new Date(body.expiresAt.trim());
      if (Number.isNaN(parsed.getTime())) {
        return json({ error: "Invalid expiresAt date." }, 400);
      }
      expiresAt = parsed.toISOString();
    }

    const created: CouponRow[] = [];

    for (let i = 0; i < count; i++) {
      let inserted = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = customCode ?? generate6LetterCode();
        const insertRes = await fetch(`${baseUrl}/rest/v1/santa_coupons`, {
          method: "POST",
          headers: {
            ...supabaseHeaders(env),
            Prefer: "return=representation",
          },
          body: JSON.stringify({
            code,
            amount_cents: amountCents,
            max_redemptions: maxRedemptions,
            note,
            expires_at: expiresAt,
          }),
        });

        if (insertRes.ok) {
          const rows = (await insertRes.json()) as CouponRow[];
          if (rows[0]) {
            created.push(rows[0]);
            inserted = true;
            break;
          }
        }

        const errText = await insertRes.text().catch(() => "");
        if (insertRes.status === 409 && !customCode) {
          continue;
        }
        if (insertRes.status === 409 && customCode) {
          return json({ error: `Coupon code "${customCode}" already exists.` }, 409);
        }
        return json(
          { error: `Failed to create coupon (${insertRes.status}): ${errText.slice(0, 200)}` },
          500,
        );
      }

      if (!inserted) {
        return json({ error: "Could not generate a unique coupon code after retries." }, 500);
      }
    }

    return json(
      {
        created: created.map((c) => ({
          id: c.id,
          code: c.code,
          amountCents: c.amount_cents,
          maxRedemptions: c.max_redemptions,
          redemptionCount: c.redemption_count,
          isActive: c.is_active,
          note: c.note,
          expiresAt: c.expires_at,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
        })),
      },
      201,
    );
  }

  // PATCH /api/admin/coupons/:id
  const couponMatch = pathname.match(/^\/api\/admin\/coupons\/([^/]+)$/);
  if (couponMatch && request.method === "PATCH") {
    const couponId = decodeURIComponent(couponMatch[1]);
    let body: { isActive?: boolean };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }

    if (typeof body.isActive !== "boolean") {
      return json({ error: "isActive (boolean) is required." }, 400);
    }

    const patchRes = await fetch(
      `${baseUrl}/rest/v1/santa_coupons?id=eq.${encodeURIComponent(couponId)}`,
      {
        method: "PATCH",
        headers: {
          ...supabaseHeaders(env),
          Prefer: "return=representation",
        },
        body: JSON.stringify({ is_active: body.isActive }),
      },
    );

    if (!patchRes.ok) {
      return json({ error: "Failed to update coupon" }, 500);
    }

    const rows = (await patchRes.json()) as CouponRow[];
    const row = rows[0];
    if (!row) {
      return json({ error: "Coupon not found" }, 404);
    }

    return json({
      coupon: {
        id: row.id,
        code: row.code,
        amountCents: row.amount_cents,
        maxRedemptions: row.max_redemptions,
        redemptionCount: row.redemption_count,
        isActive: row.is_active,
        note: row.note,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    });
  }

  // GET /api/admin/settings
  if (pathname === "/api/admin/settings" && request.method === "GET") {
    const settings = await fetchVideoProviderSettings(env);
    return json({ settings });
  }

  // PATCH /api/admin/settings
  if (pathname === "/api/admin/settings" && request.method === "PATCH") {
    let body: { cloudReplicateEnabled?: boolean; cloudMinimaxEnabled?: boolean };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }

    if (
      typeof body.cloudReplicateEnabled !== "boolean" ||
      typeof body.cloudMinimaxEnabled !== "boolean"
    ) {
      return json(
        { error: "cloudReplicateEnabled and cloudMinimaxEnabled (booleans) are required." },
        400,
      );
    }

    const upsertRes = await fetch(`${baseUrl}/rest/v1/santa_settings?on_conflict=id`, {
      method: "POST",
      headers: {
        ...supabaseHeaders(env),
        Prefer: "resolution=merge-duplicates,return=representation",
      },
      body: JSON.stringify({
        id: 1,
        cloud_replicate_enabled: body.cloudReplicateEnabled,
        cloud_minimax_enabled: body.cloudMinimaxEnabled,
        updated_by: auth.admin.email,
      }),
    });

    if (!upsertRes.ok) {
      const errText = await upsertRes.text().catch(() => "");
      return json(
        {
          error: `Failed to save settings (${upsertRes.status}). Ensure migration 007_video_provider_settings.sql is applied.`,
          detail: errText.slice(0, 200),
        },
        500,
      );
    }

    const rows = (await upsertRes.json()) as Array<{
      cloud_replicate_enabled: boolean;
      cloud_minimax_enabled: boolean;
      updated_by: string | null;
      updated_at: string | null;
    }>;
    const saved = rows[0];
    const settings = {
      cloudReplicateEnabled: saved ? Boolean(saved.cloud_replicate_enabled) : body.cloudReplicateEnabled,
      cloudMinimaxEnabled: saved ? Boolean(saved.cloud_minimax_enabled) : body.cloudMinimaxEnabled,
      updatedBy: saved?.updated_by ?? auth.admin.email,
      updatedAt: saved?.updated_at ?? new Date().toISOString(),
    };

    let triggeredCloudWorker = false;
    let queuedCount = 0;

    if (settings.cloudReplicateEnabled || settings.cloudMinimaxEnabled) {
      const queuedRes = await fetch(
        `${baseUrl}/rest/v1/santa_video_jobs?select=id&status=eq.queued&limit=50`,
        { headers: supabaseHeaders(env) },
      );
      if (queuedRes.ok) {
        const queuedRows = (await queuedRes.json()) as Array<{ id: string }>;
        queuedCount = queuedRows.length;
        if (queuedCount > 0) {
          triggeredCloudWorker = await triggerGitHubWorker(env, "admin-settings-toggle");
        }
      }
    }

    return json({ settings, triggeredCloudWorker, queuedCount });
  }

  // GET /api/admin/jobs
  if (pathname === "/api/admin/jobs" && request.method === "GET") {
    const url = new URL(request.url);
    const statusParam = (url.searchParams.get("status") || "all").trim().toLowerCase();
    const limitParam = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 100)));

    const filters: string[] = [];
    if (statusParam === "queued") {
      filters.push("status=eq.queued");
    } else if (statusParam === "running") {
      filters.push("status=in.(processing,uploading)");
    } else if (statusParam === "completed") {
      filters.push("status=eq.completed");
    } else if (statusParam === "failed") {
      filters.push("status=eq.failed");
    }

    const selectCols = [
      "id",
      "user_id",
      "notify_email",
      "provider",
      "status",
      "stage",
      "progress",
      "child_name",
      "duration_mode",
      "r2_key",
      "video_url",
      "attempts",
      "max_attempts",
      "locked_by",
      "heartbeat_at",
      "next_retry_at",
      "error_message",
      "cost_cents",
      "refunded_at",
      "queued_email_status",
      "ready_email_status",
      "failed_email_status",
      "created_at",
      "started_at",
      "completed_at",
      "updated_at",
    ].join(",");

    const queryParts = [
      `select=${selectCols}`,
      ...filters,
      "order=created_at.desc",
      `limit=${limitParam}`,
    ];

    const res = await fetch(`${baseUrl}/rest/v1/santa_video_jobs?${queryParts.join("&")}`, {
      headers: supabaseHeaders(env),
    });

    if (!res.ok) {
      return json({ error: "Failed to load task queue" }, 500);
    }

    const rows = (await res.json()) as AdminVideoJobRow[];
    return json({ jobs: rows.map((row) => mapAdminJob(row, env)) });
  }

  // GET /api/admin/payments
  if (pathname === "/api/admin/payments" && request.method === "GET") {
    const paymentsRes = await fetch(
      `${baseUrl}/rest/v1/santa_stripe_payments?order=created_at.desc&limit=200`,
      { headers: supabaseHeaders(env) },
    );

    if (!paymentsRes.ok) {
      return json({ error: "Failed to load Stripe payments" }, 500);
    }

    const payments = (await paymentsRes.json()) as StripePaymentRow[];
    const userIds = Array.from(new Set(payments.map((p) => p.user_id)));

    const walletMap = new Map<string, WalletBalanceRow>();
    if (userIds.length > 0) {
      const inClause = userIds.map((id) => encodeURIComponent(id)).join(",");
      const walletsRes = await fetch(
        `${baseUrl}/rest/v1/santa_credit_wallets?user_id=in.(${inClause})&select=user_id,balance_cents,paid_balance_cents`,
        { headers: supabaseHeaders(env) },
      );
      if (walletsRes.ok) {
        const wallets = (await walletsRes.json()) as WalletBalanceRow[];
        for (const w of wallets) {
          walletMap.set(w.user_id, w);
        }
      }
    }

    return json({
      stripeConfigured: Boolean(env.STRIPE_SECRET_KEY?.trim()),
      payments: payments.map((p) => {
        const wallet = walletMap.get(p.user_id);
        const walletBalanceCents = wallet?.balance_cents ?? 0;
        const walletPaidBalanceCents = wallet?.paid_balance_cents ?? 0;
        const remainingPaymentCents = Math.max(0, p.amount_cents - p.refunded_cents);
        const maxRefundableCents = Math.min(remainingPaymentCents, walletPaidBalanceCents);
        return {
          id: p.id,
          userId: p.user_id,
          userEmail: p.user_email,
          stripeSessionId: p.stripe_session_id,
          stripePaymentIntentId: p.stripe_payment_intent_id,
          stripeChargeId: p.stripe_charge_id,
          amountCents: p.amount_cents,
          refundedCents: p.refunded_cents,
          remainingPaymentCents,
          walletBalanceCents,
          walletPaidBalanceCents,
          walletPromoBalanceCents: Math.max(0, walletBalanceCents - walletPaidBalanceCents),
          maxRefundableCents,
          currency: p.currency,
          status: p.status,
          lastRefundId: p.last_refund_id,
          lastRefundReason: p.last_refund_reason,
          lastRefundedBy: p.last_refunded_by,
          lastRefundedAt: p.last_refunded_at,
          createdAt: p.created_at,
        };
      }),
    });
  }

  // POST /api/admin/payments/:id/refund
  const refundMatch = pathname.match(/^\/api\/admin\/payments\/([^/]+)\/refund$/);
  if (refundMatch && request.method === "POST") {
    const secretKey = env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      return json({ error: "STRIPE_SECRET_KEY is not configured." }, 503);
    }

    const paymentId = decodeURIComponent(refundMatch[1]);
    let body: { amountCents?: number; reason?: string } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      body = {};
    }

    const paymentRes = await fetch(
      `${baseUrl}/rest/v1/santa_stripe_payments?id=eq.${encodeURIComponent(paymentId)}`,
      { headers: supabaseHeaders(env) },
    );
    if (!paymentRes.ok) {
      return json({ error: "Failed to look up payment" }, 500);
    }
    const paymentRows = (await paymentRes.json()) as StripePaymentRow[];
    const payment = paymentRows[0];
    if (!payment) {
      return json({ error: "Payment not found" }, 404);
    }
    if (!payment.stripe_payment_intent_id) {
      return json(
        { error: "This payment does not have a Stripe PaymentIntent ID on file." },
        400,
      );
    }

    const walletRes = await fetch(
      `${baseUrl}/rest/v1/santa_credit_wallets?user_id=eq.${encodeURIComponent(payment.user_id)}&select=user_id,balance_cents,paid_balance_cents`,
      { headers: supabaseHeaders(env) },
    );
    const walletRows = walletRes.ok ? ((await walletRes.json()) as WalletBalanceRow[]) : [];
    const wallet = walletRows[0] ?? {
      user_id: payment.user_id,
      balance_cents: 0,
      paid_balance_cents: 0,
    };

    const remainingPaymentCents = Math.max(0, payment.amount_cents - payment.refunded_cents);
    const maxRefundableCents = Math.min(remainingPaymentCents, wallet.paid_balance_cents);

    if (maxRefundableCents <= 0) {
      return json(
        {
          error:
            remainingPaymentCents <= 0
              ? "This payment has already been fully refunded."
              : "User has $0.00 in refundable card credits remaining (coupon/welcome credits cannot be refunded to a card).",
        },
        400,
      );
    }

    const requestedCents =
      typeof body.amountCents === "number" && Number.isFinite(body.amountCents)
        ? Math.round(body.amountCents)
        : maxRefundableCents;

    if (requestedCents <= 0 || requestedCents > maxRefundableCents) {
      return json(
        {
          error: `Refund amount must be between $0.01 and $${(maxRefundableCents / 100).toFixed(2)} (card-funded balance only).`,
          maxRefundableCents,
        },
        400,
      );
    }

    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";

    const isFullRemainingRefund = requestedCents === remainingPaymentCents;
    let stripeAmountCents: number | undefined = isFullRemainingRefund ? undefined : requestedCents;

    if (!isFullRemainingRefund) {
      // Scale partial refunds proportionally when Managed Payments collected sales tax/VAT
      // (e.g., refunding $5.00 of a $10.00 top-up that charged $11.30 refunds $5.65 on the card).
      try {
        const pi = await retrieveStripePaymentIntent(secretKey, payment.stripe_payment_intent_id);
        if (typeof pi.amount === "number" && pi.amount > payment.amount_cents) {
          stripeAmountCents = Math.round((requestedCents * pi.amount) / payment.amount_cents);
        }
      } catch (err) {
        console.warn(
          JSON.stringify({
            event: "stripe_pi_lookup_failed_before_partial_refund",
            paymentId: payment.id,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    }

    let stripeRefund;
    try {
      stripeRefund = await createStripeRefund(secretKey, {
        paymentIntentId: payment.stripe_payment_intent_id,
        amountCents: stripeAmountCents,
        reason: reason || undefined,
        adminEmail: auth.admin.email,
        paymentId: payment.id,
        idempotencyKey: `santa-refund-${payment.id}-${payment.refunded_cents}-${requestedCents}`,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "stripe_admin_refund_failed",
          paymentId: payment.id,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return json(
        { error: err instanceof Error ? err.message : "Stripe refund request failed" },
        502,
      );
    }

    const rpcRes = await fetch(`${baseUrl}/rest/v1/rpc/santa_record_stripe_refund`, {
      method: "POST",
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        p_payment_id: payment.id,
        p_refund_cents: requestedCents,
        p_stripe_refund_id: stripeRefund.id,
        p_reason: reason || "Admin card refund",
        p_admin_email: auth.admin.email,
        p_allow_clamp: false,
      }),
    });

    if (!rpcRes.ok) {
      const errText = await rpcRes.text().catch(() => "");
      console.error(
        JSON.stringify({
          event: "stripe_refund_rpc_failed_after_stripe_call",
          paymentId: payment.id,
          stripeRefundId: stripeRefund.id,
          errText,
        }),
      );
      return json(
        {
          error: `Stripe refund ${stripeRefund.id} succeeded, but failed to update local ledger. Please check Supabase.`,
          stripeRefundId: stripeRefund.id,
        },
        500,
      );
    }

    const rpcData = (await rpcRes.json()) as Record<string, unknown>;
    return json({
      ok: true,
      stripeRefundId: stripeRefund.id,
      stripeStatus: stripeRefund.status,
      stripeRefundedCents: stripeRefund.amount,
      ...rpcData,
    });
  }

  return json({ error: "Admin endpoint not found" }, 404);
}
