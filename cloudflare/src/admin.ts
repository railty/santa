import { fetchVideoProviderSettings, triggerGitHubWorker } from "./index";

export interface AdminEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ADMIN_EMAILS?: string;
  R2_PUBLIC_BASE_URL?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_REPO?: string;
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

  return json({ error: "Admin endpoint not found" }, 404);
}
