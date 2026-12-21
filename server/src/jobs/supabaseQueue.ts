import { config, type QueueTargetProvider } from "../config.js";
import type { SantaSceneId } from "../scenes.js";
import { resolveR2VideoUrl } from "../services/r2.js";
import { supabaseAdmin } from "../services/supabase.js";
import type { JobStatus, VideoJob } from "./jobStore.js";

export type DbJobStatus = "queued" | "processing" | "uploading" | "completed" | "failed";
export type EmailDeliveryStatus = "pending" | "sent" | "failed";

export interface SantaVideoJobPayload {
  childName: string;
  lines: string[];
  durationMode: "15s" | "30s";
  sceneId?: SantaSceneId;
}

export interface SantaVideoJobRow {
  id: string;
  user_id: string;
  notify_email: string;
  provider: QueueTargetProvider;
  status: DbJobStatus;
  stage: string;
  progress: number;
  child_name: string;
  duration_mode: "15s" | "30s";
  payload: SantaVideoJobPayload;
  r2_key: string | null;
  video_url: string | null;
  queued_email_status: EmailDeliveryStatus;
  queued_email_sent_at: string | null;
  ready_email_status: EmailDeliveryStatus;
  ready_email_sent_at: string | null;
  failed_email_status: EmailDeliveryStatus;
  failed_email_sent_at: string | null;
  attempts: number;
  max_attempts: number;
  next_retry_at: string | null;
  locked_by: string | null;
  heartbeat_at: string | null;
  error_message: string | null;
  cost_cents: number;
  refunded_at: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface CreditPricing {
  welcomeCreditCents: number;
  price15sCents: number;
  price30sCents: number;
  allowedTopupCents: number[];
}

export interface CreditLedgerItem {
  id: string;
  deltaCents: number;
  balanceAfterCents: number;
  entryType:
    | "welcome_bonus"
    | "video_charge"
    | "video_refund"
    | "coupon_redeem"
    | "stripe_topup"
    | "admin_adjustment";
  referenceId: string | null;
  description: string;
  createdAt: string;
}

export interface CreditSummary {
  balanceCents: number;
  hasWallet: boolean;
  pricing: CreditPricing;
  ledger: CreditLedgerItem[];
}

export interface EnqueueWithCreditResult {
  ok: boolean;
  deduplicated?: boolean;
  code?: string;
  error?: string;
  job?: SantaVideoJobRow;
  balanceCents?: number;
  costCents?: number;
}

export interface RedeemCouponResult {
  ok: boolean;
  code?: string;
  error?: string;
  amountCents?: number;
  balanceCents?: number;
}

export interface RefundJobResult {
  ok: boolean;
  refunded?: boolean;
  amountCents?: number;
  balanceCents?: number;
  error?: string;
}

const TABLE = "santa_video_jobs";

function mapDbStatus(status: DbJobStatus): JobStatus {
  if (status === "processing" || status === "uploading") return "running";
  return status;
}

export async function rowToVideoJob(row: SantaVideoJobRow): Promise<VideoJob> {
  let videoUrl = row.video_url ?? undefined;

  // If stored in R2 without a static public base URL, refresh a presigned URL on read
  if (row.status === "completed" && row.r2_key && config.r2.enabled && !config.r2.publicBaseUrl) {
    try {
      videoUrl = await resolveR2VideoUrl(row.r2_key);
    } catch {
      // Fall back to stored video_url if presigning fails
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

function requireAdmin() {
  if (!supabaseAdmin) {
    throw new Error("Supabase admin client is not configured");
  }
  return supabaseAdmin;
}

export async function enqueueSupabaseJob(params: {
  userId: string;
  notifyEmail: string;
  childName: string;
  lines: string[];
  durationMode: "15s" | "30s";
  sceneId?: SantaSceneId;
  provider?: QueueTargetProvider;
}): Promise<SantaVideoJobRow> {
  const client = requireAdmin();
  const payload: SantaVideoJobPayload = {
    childName: params.childName,
    lines: params.lines,
    durationMode: params.durationMode,
    ...(params.sceneId ? { sceneId: params.sceneId } : {}),
  };

  const { data, error } = await client
    .from(TABLE)
    .insert({
      user_id: params.userId,
      notify_email: params.notifyEmail,
      provider: params.provider ?? config.queue.targetProvider,
      status: "queued",
      stage: "Queued in Santa's workshop — waiting for the next available elf...",
      progress: 5,
      child_name: params.childName,
      duration_mode: params.durationMode,
      payload,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(`Failed to enqueue video job: ${error?.message || "unknown error"}`);
  }

  return data as SantaVideoJobRow;
}

export async function getSupabaseJob(jobId: string): Promise<SantaVideoJobRow | null> {
  const client = requireAdmin();
  const { data, error } = await client
    .from(TABLE)
    .select("*")
    .eq("id", jobId)
    .maybeSingle();

  if (error) {
    // Invalid UUID syntax returns Postgres 22P02 -> treat as not found
    if (error.code === "22P02") return null;
    throw new Error(`Failed to fetch job ${jobId}: ${error.message}`);
  }

  return (data as SantaVideoJobRow | null) ?? null;
}

export async function listUserSupabaseJobs(userId: string, limit = 20): Promise<SantaVideoJobRow[]> {
  const client = requireAdmin();
  const { data, error } = await client
    .from(TABLE)
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Failed to list user jobs: ${error.message}`);
  }

  return (data as SantaVideoJobRow[]) ?? [];
}

export async function updateSupabaseJob(
  jobId: string,
  patch: Partial<
    Pick<
      SantaVideoJobRow,
      | "provider"
      | "status"
      | "stage"
      | "progress"
      | "r2_key"
      | "video_url"
      | "queued_email_status"
      | "queued_email_sent_at"
      | "ready_email_status"
      | "ready_email_sent_at"
      | "failed_email_status"
      | "failed_email_sent_at"
      | "next_retry_at"
      | "heartbeat_at"
      | "completed_at"
      | "error_message"
      | "locked_by"
    >
  >,
): Promise<void> {
  const client = requireAdmin();
  const { error } = await client.from(TABLE).update(patch).eq("id", jobId);
  if (error) {
    console.error(`[supabaseQueue] failed to update job ${jobId}:`, error.message);
  }
}

export async function claimNextSupabaseJob(
  workerId: string,
  providers: QueueTargetProvider[] = ["any", "minimax", "comfyui", "replicate"],
): Promise<SantaVideoJobRow | null> {
  const client = requireAdmin();
  const { data, error } = await client.rpc("santa_claim_next_video_job", {
    p_worker_id: workerId,
    p_providers: providers,
  });

  if (error) {
    console.error("[supabaseQueue] claim RPC failed:", error.message);
    return null;
  }

  const rows = Array.isArray(data) ? (data as SantaVideoJobRow[]) : [];
  return rows[0] ?? null;
}

export async function requeueStaleSupabaseJobs(staleMinutes = 15): Promise<number> {
  const client = requireAdmin();
  const { data, error } = await client.rpc("santa_requeue_stale_video_jobs", {
    p_stale_minutes: staleMinutes,
  });

  if (error) {
    console.error("[supabaseQueue] requeue stale RPC failed:", error.message);
    return 0;
  }

  return typeof data === "number" ? data : 0;
}

/**
 * Finds completed jobs whose "Video Ready" email failed (e.g. rate limit or
 * transient network glitch) so the worker can retry ONLY the email without
 * ever re-rendering the video.
 */
export async function listFailedReadyEmailJobs(limit = 5): Promise<SantaVideoJobRow[]> {
  const client = requireAdmin();
  const { data, error } = await client
    .from(TABLE)
    .select("*")
    .eq("status", "completed")
    .eq("ready_email_status", "failed")
    .order("completed_at", { ascending: true })
    .limit(limit);

  if (error) {
    console.error("[supabaseQueue] listFailedReadyEmailJobs failed:", error.message);
    return [];
  }

  return (data as SantaVideoJobRow[]) ?? [];
}

/**
 * Finds permanently failed jobs whose failure notification email has not yet
 * been sent (either due to a transient email error or because the job was
 * marked failed by stale-job recovery).
 */
export async function listPendingFailedEmailJobs(limit = 5): Promise<SantaVideoJobRow[]> {
  const client = requireAdmin();
  const { data, error } = await client
    .from(TABLE)
    .select("*")
    .eq("status", "failed")
    .in("failed_email_status", ["pending", "failed"])
    .order("updated_at", { ascending: true })
    .limit(limit);

  if (error) {
    console.error("[supabaseQueue] listPendingFailedEmailJobs failed:", error.message);
    return [];
  }

  return (data as SantaVideoJobRow[]) ?? [];
}

export async function getCreditSummary(
  userId: string | null,
  limit = 25,
): Promise<CreditSummary> {
  const client = requireAdmin();
  const { data, error } = await client.rpc("santa_get_credit_summary", {
    p_user_id: userId,
    p_limit: limit,
  });

  if (error || !data) {
    throw new Error(`Failed to fetch credit summary: ${error?.message || "unknown error"}`);
  }

  return data as CreditSummary;
}

export async function enqueueSupabaseJobWithCredit(params: {
  userId: string;
  notifyEmail: string;
  childName: string;
  lines: string[];
  durationMode: "15s" | "30s";
  sceneId?: SantaSceneId;
  provider?: QueueTargetProvider;
  idempotencyKey?: string | null;
}): Promise<EnqueueWithCreditResult> {
  const client = requireAdmin();
  const payload: SantaVideoJobPayload = {
    childName: params.childName,
    lines: params.lines,
    durationMode: params.durationMode,
    ...(params.sceneId ? { sceneId: params.sceneId } : {}),
  };

  const { data, error } = await client.rpc("santa_enqueue_video_with_credit", {
    p_user_id: params.userId,
    p_notify_email: params.notifyEmail,
    p_provider: params.provider ?? config.queue.targetProvider,
    p_child_name: params.childName,
    p_duration_mode: params.durationMode,
    p_payload: payload,
    p_idempotency_key: params.idempotencyKey ?? null,
  });

  if (error || !data) {
    throw new Error(`Failed to enqueue video job: ${error?.message || "unknown error"}`);
  }

  return data as EnqueueWithCreditResult;
}

export async function redeemCoupon(userId: string, code: string): Promise<RedeemCouponResult> {
  const client = requireAdmin();
  const { data, error } = await client.rpc("santa_redeem_coupon", {
    p_user_id: userId,
    p_code: code,
  });

  if (error || !data) {
    throw new Error(`Failed to redeem coupon: ${error?.message || "unknown error"}`);
  }

  return data as RedeemCouponResult;
}

export async function refundSupabaseJob(
  jobId: string,
  reason = "Video generation failed",
): Promise<RefundJobResult> {
  const client = requireAdmin();
  const { data, error } = await client.rpc("santa_refund_video_job", {
    p_job_id: jobId,
    p_reason: reason,
  });

  if (error || !data) {
    console.error(`[supabaseQueue] refund RPC failed for job ${jobId}:`, error?.message);
    return { ok: false, error: error?.message || "unknown error" };
  }

  return data as RefundJobResult;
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

export async function getVideoProviderSettings(): Promise<VideoProviderSettings> {
  if (!supabaseAdmin) return DEFAULT_VIDEO_SETTINGS;

  const { data, error } = await supabaseAdmin
    .from("santa_settings")
    .select("cloud_replicate_enabled,cloud_minimax_enabled,updated_by,updated_at")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    if (error) {
      console.warn(`[supabaseQueue] failed to read santa_settings: ${error.message}`);
    }
    return DEFAULT_VIDEO_SETTINGS;
  }

  return {
    cloudReplicateEnabled: Boolean(data.cloud_replicate_enabled),
    cloudMinimaxEnabled: Boolean(data.cloud_minimax_enabled),
    updatedBy: (data.updated_by as string | null) ?? null,
    updatedAt: (data.updated_at as string | null) ?? null,
  };
}

export async function updateVideoProviderSettings(params: {
  cloudReplicateEnabled: boolean;
  cloudMinimaxEnabled: boolean;
  updatedBy: string;
}): Promise<VideoProviderSettings> {
  const client = requireAdmin();
  const { data, error } = await client
    .from("santa_settings")
    .upsert(
      {
        id: 1,
        cloud_replicate_enabled: params.cloudReplicateEnabled,
        cloud_minimax_enabled: params.cloudMinimaxEnabled,
        updated_by: params.updatedBy,
      },
      { onConflict: "id" },
    )
    .select("cloud_replicate_enabled,cloud_minimax_enabled,updated_by,updated_at")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to update santa_settings");
  }

  return {
    cloudReplicateEnabled: Boolean(data.cloud_replicate_enabled),
    cloudMinimaxEnabled: Boolean(data.cloud_minimax_enabled),
    updatedBy: (data.updated_by as string | null) ?? null,
    updatedAt: (data.updated_at as string | null) ?? null,
  };
}

export async function countQueuedSupabaseJobs(): Promise<number> {
  if (!supabaseAdmin) return 0;
  const { count, error } = await supabaseAdmin
    .from(TABLE)
    .select("id", { count: "exact", head: true })
    .eq("status", "queued");
  if (error) return 0;
  return count ?? 0;
}
