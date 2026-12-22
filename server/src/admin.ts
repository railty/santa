import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { config } from "./config.js";
import {
  countQueuedSupabaseJobs,
  getVideoProviderSettings,
  updateVideoProviderSettings,
} from "./jobs/supabaseQueue.js";
import { supabaseAdmin, verifyAuthenticatedUser } from "./services/supabase.js";

const ALLOWED_DOLLARS = new Set([10, 25, 50, 100]);
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function generate6LetterCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function diffSeconds(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;
  return Math.round((endMs - startMs) / 100) / 10;
}

interface AdminRequest extends Request {
  adminEmail?: string;
}

async function requireAdmin(req: AdminRequest, res: Response, next: NextFunction): Promise<void> {
  const allowlist = new Set(config.adminEmails);
  if (allowlist.size === 0) {
    res.status(403).json({ error: "Admin access is not configured (ADMIN_EMAILS is empty)." });
    return;
  }

  const auth = await verifyAuthenticatedUser(req.headers.authorization);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const email = auth.user.email.trim().toLowerCase();
  if (!allowlist.has(email)) {
    res.status(403).json({ error: "Your account is not authorized for admin access." });
    return;
  }

  req.adminEmail = email;
  next();
}

export function createAdminRouter(): Router {
  const router = Router();
  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    void requireAdmin(req as AdminRequest, res, next);
  });

  router.get("/me", (req, res) => {
    res.json({ ok: true, email: (req as AdminRequest).adminEmail });
  });

  router.get("/overview", async (req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }
    const { data, error } = await supabaseAdmin.rpc("santa_admin_overview");
    if (error) {
      res.status(500).json({ error: `Failed to load admin overview: ${error.message}` });
      return;
    }
    res.json({ overview: data, adminEmail: (req as AdminRequest).adminEmail });
  });

  router.get("/users", async (_req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }
    const { data, error } = await supabaseAdmin.rpc("santa_admin_registered_users");
    if (error) {
      res.status(500).json({ error: `Failed to load registered users: ${error.message}` });
      return;
    }
    res.json({ users: Array.isArray(data) ? data : [] });
  });

  router.get("/users/:userId/chats/:chatId", async (req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }

    const userId = String(req.params.userId || "").trim();
    const chatId = String(req.params.chatId || "").trim();
    if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(chatId)) {
      res.status(400).json({ error: "Invalid user or chat ID." });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("app_conversations")
      .select("id,title,preview,messages,metadata,pinned,archived_at,created_at,updated_at")
      .eq("id", chatId)
      .eq("user_id", userId)
      .eq("project", "santa")
      .maybeSingle();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: "Conversation not found." });
      return;
    }

    res.json({
      conversation: {
        id: data.id,
        title: data.title,
        preview: data.preview,
        pinned: Boolean(data.pinned),
        archivedAt: data.archived_at,
        metadata: data.metadata ?? {},
        messages: Array.isArray(data.messages) ? data.messages : [],
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    });
  });

  router.get("/users/:userId", async (req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }

    const userId = String(req.params.userId || "").trim();
    if (!UUID_REGEX.test(userId)) {
      res.status(400).json({ error: "Invalid user ID." });
      return;
    }

    const [authUserRes, walletRes, convsRes, jobsRes] = await Promise.all([
      supabaseAdmin.auth.admin.getUserById(userId),
      supabaseAdmin
        .from("santa_credit_wallets")
        .select("user_id,balance_cents,paid_balance_cents")
        .eq("user_id", userId)
        .maybeSingle(),
      supabaseAdmin
        .from("app_conversations")
        .select("id,title,preview,metadata,pinned,archived_at,created_at,updated_at")
        .eq("project", "santa")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("santa_video_jobs")
        .select(
          "id,user_id,notify_email,provider,status,stage,progress,child_name,duration_mode,payload,r2_key,video_url,attempts,max_attempts,locked_by,heartbeat_at,next_retry_at,error_message,cost_cents,refunded_at,queued_email_status,ready_email_status,failed_email_status,created_at,started_at,completed_at,updated_at",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    if (authUserRes.error || !authUserRes.data?.user) {
      res.status(404).json({ error: authUserRes.error?.message || "User not found." });
      return;
    }

    const authUser = authUserRes.data.user;
    const balanceCents = walletRes.data?.balance_cents ?? 0;
    const paidBalanceCents = walletRes.data?.paid_balance_cents ?? 0;
    const nowIso = new Date().toISOString();

    const jobs = (jobsRes.data || []).map((row) => {
      let videoUrl = row.video_url ?? undefined;
      if (row.status === "completed" && row.r2_key) {
        videoUrl = config.r2.publicBaseUrl
          ? `${config.r2.publicBaseUrl}/${row.r2_key.replace(/^\/+/, "")}`
          : `/api/media/${row.r2_key.replace(/^\/+/, "")}`;
      }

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
    });

    res.json({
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
      conversations: (convsRes.data || []).map((c) => ({
        id: c.id,
        title: c.title,
        preview: c.preview,
        pinned: Boolean(c.pinned),
        archivedAt: c.archived_at,
        metadata: c.metadata ?? {},
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      })),
      jobs,
    });
  });

  router.get("/coupons", async (_req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }

    const [couponsRes, redemptionsRes] = await Promise.all([
      supabaseAdmin
        .from("santa_coupons")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("santa_coupon_redemptions")
        .select("*")
        .order("redeemed_at", { ascending: false })
        .limit(100),
    ]);

    if (couponsRes.error) {
      res.status(500).json({ error: couponsRes.error.message });
      return;
    }

    res.json({
      coupons: (couponsRes.data || []).map((c) => ({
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
      redemptions: (redemptionsRes.data || []).map((r) => ({
        id: r.id,
        couponId: r.coupon_id,
        userId: r.user_id,
        code: r.code,
        amountCents: r.amount_cents,
        redeemedAt: r.redeemed_at,
      })),
    });
  });

  router.post("/coupons", async (req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }

    const body = (req.body || {}) as {
      amountDollars?: number;
      count?: number;
      customCode?: string;
      maxRedemptions?: number;
      note?: string;
      expiresAt?: string | null;
    };

    const amountDollars = Number(body.amountDollars);
    if (!ALLOWED_DOLLARS.has(amountDollars)) {
      res.status(400).json({ error: "amountDollars must be 10, 25, 50, or 100." });
      return;
    }
    const amountCents = amountDollars * 100;

    const customCode = body.customCode?.trim().toUpperCase() || null;
    if (customCode && !/^[A-Z]{6}$/.test(customCode)) {
      res.status(400).json({ error: "Custom code must be exactly 6 letters (A-Z)." });
      return;
    }

    const count = customCode ? 1 : Math.floor(Number(body.count ?? 1));
    if (!Number.isFinite(count) || count < 1 || count > 50) {
      res.status(400).json({ error: "count must be between 1 and 50." });
      return;
    }

    const maxRedemptions = Math.floor(Number(body.maxRedemptions ?? 1));
    if (!Number.isFinite(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 10000) {
      res.status(400).json({ error: "maxRedemptions must be between 1 and 10000." });
      return;
    }

    const note = body.note?.trim() ? body.note.trim().slice(0, 200) : null;

    let expiresAt: string | null = null;
    if (body.expiresAt && body.expiresAt.trim()) {
      const parsed = new Date(body.expiresAt.trim());
      if (Number.isNaN(parsed.getTime())) {
        res.status(400).json({ error: "Invalid expiresAt date." });
        return;
      }
      expiresAt = parsed.toISOString();
    }

    const created: Array<Record<string, unknown>> = [];

    for (let i = 0; i < count; i++) {
      let inserted = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = customCode ?? generate6LetterCode();
        const { data, error } = await supabaseAdmin
          .from("santa_coupons")
          .insert({
            code,
            amount_cents: amountCents,
            max_redemptions: maxRedemptions,
            note,
            expires_at: expiresAt,
          })
          .select("*")
          .single();

        if (!error && data) {
          created.push({
            id: data.id,
            code: data.code,
            amountCents: data.amount_cents,
            maxRedemptions: data.max_redemptions,
            redemptionCount: data.redemption_count,
            isActive: data.is_active,
            note: data.note,
            expiresAt: data.expires_at,
            createdAt: data.created_at,
            updatedAt: data.updated_at,
          });
          inserted = true;
          break;
        }

        if (error?.code === "23505" && !customCode) {
          continue;
        }
        if (error?.code === "23505" && customCode) {
          res.status(409).json({ error: `Coupon code "${customCode}" already exists.` });
          return;
        }
        res.status(500).json({ error: error?.message || "Failed to create coupon" });
        return;
      }

      if (!inserted) {
        res.status(500).json({ error: "Could not generate a unique coupon code after retries." });
        return;
      }
    }

    res.status(201).json({ created });
  });

  router.patch("/coupons/:id", async (req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }

    const { isActive } = (req.body || {}) as { isActive?: boolean };
    if (typeof isActive !== "boolean") {
      res.status(400).json({ error: "isActive (boolean) is required." });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from("santa_coupons")
      .update({ is_active: isActive })
      .eq("id", req.params.id)
      .select("*")
      .single();

    if (error || !data) {
      res.status(404).json({ error: error?.message || "Coupon not found" });
      return;
    }

    res.json({
      coupon: {
        id: data.id,
        code: data.code,
        amountCents: data.amount_cents,
        maxRedemptions: data.max_redemptions,
        redemptionCount: data.redemption_count,
        isActive: data.is_active,
        note: data.note,
        expiresAt: data.expires_at,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    });
  });

  router.get("/settings", async (_req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }
    const settings = await getVideoProviderSettings();
    res.json({ settings });
  });

  router.patch("/settings", async (req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }

    const body = (req.body || {}) as {
      cloudReplicateEnabled?: boolean;
      cloudMinimaxEnabled?: boolean;
    };
    if (
      typeof body.cloudReplicateEnabled !== "boolean" ||
      typeof body.cloudMinimaxEnabled !== "boolean"
    ) {
      res.status(400).json({
        error: "cloudReplicateEnabled and cloudMinimaxEnabled (booleans) are required.",
      });
      return;
    }

    try {
      const settings = await updateVideoProviderSettings({
        cloudReplicateEnabled: body.cloudReplicateEnabled,
        cloudMinimaxEnabled: body.cloudMinimaxEnabled,
        updatedBy: (req as AdminRequest).adminEmail || "admin",
      });

      let triggeredCloudWorker = false;
      let queuedCount = 0;

      if (settings.cloudReplicateEnabled || settings.cloudMinimaxEnabled) {
        queuedCount = await countQueuedSupabaseJobs();
        const ghToken = process.env.GITHUB_DISPATCH_TOKEN?.trim();
        const ghRepo = process.env.GITHUB_REPO?.trim();
        if (queuedCount > 0 && ghToken && ghRepo) {
          try {
            const ghRes = await fetch(`https://api.github.com/repos/${ghRepo}/dispatches`, {
              method: "POST",
              headers: {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${ghToken}`,
                "User-Agent": "santa-workshop-server",
                "X-GitHub-Api-Version": "2022-11-28",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                event_type: "santa-video-queued",
                client_payload: { job_id: "admin-settings-toggle" },
              }),
            });
            triggeredCloudWorker = ghRes.ok;
          } catch {
            triggeredCloudWorker = false;
          }
        }
      }

      res.json({ settings, triggeredCloudWorker, queuedCount });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to save settings",
      });
    }
  });

  router.get("/jobs", async (req, res) => {
    if (!supabaseAdmin) {
      res.status(500).json({ error: "Supabase is not configured" });
      return;
    }

    const statusParam = String(req.query.status || "all").trim().toLowerCase();
    const limitParam = Math.min(200, Math.max(1, Number(req.query.limit || 100)));

    let query = supabaseAdmin
      .from("santa_video_jobs")
      .select(
        "id,user_id,notify_email,provider,status,stage,progress,child_name,duration_mode,r2_key,video_url,attempts,max_attempts,locked_by,heartbeat_at,next_retry_at,error_message,cost_cents,refunded_at,queued_email_status,ready_email_status,failed_email_status,created_at,started_at,completed_at,updated_at",
      )
      .order("created_at", { ascending: false })
      .limit(limitParam);

    if (statusParam === "queued") {
      query = query.eq("status", "queued");
    } else if (statusParam === "running") {
      query = query.in("status", ["processing", "uploading"]);
    } else if (statusParam === "completed") {
      query = query.eq("status", "completed");
    } else if (statusParam === "failed") {
      query = query.eq("status", "failed");
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const nowIso = new Date().toISOString();
    const jobs = (data || []).map((row) => {
      let videoUrl = row.video_url ?? undefined;
      if (row.status === "completed" && row.r2_key) {
        videoUrl = config.r2.publicBaseUrl
          ? `${config.r2.publicBaseUrl}/${row.r2_key.replace(/^\/+/, "")}`
          : `/api/media/${row.r2_key.replace(/^\/+/, "")}`;
      }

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
    });

    res.json({ jobs });
  });

  return router;
}
