import { supabase } from "../lib/supabase";
import type { ChatMessageItem, ConversationMetadata } from "../types";

export interface AdminUserCounts {
  total: number;
  guest: number;
  registered: number;
  newLast24h: number;
  newLast7d: number;
  activeLast24h?: number;
  activeLast7d?: number;
  landingVisitors?: number;
  landingVisitorsLast24h?: number;
  landingVisitorsLast7d?: number;
  landingOnlyGuests?: number;
}

export interface AdminDurationTiming {
  durationMode: "15s" | "30s";
  completedCount: number;
  avgWaitSec: number | null;
  avgRunSec: number | null;
  avgTotalSec: number | null;
  p50RunSec: number | null;
}

export interface AdminSampleVideoStat {
  videoId: string;
  total: number;
  last24h: number;
  last7d: number;
  uniqueUsers: number;
  starterClicks: number;
  scenePickerClicks: number;
}

export interface AdminOverview {
  generatedAt: string;
  users: {
    santa: AdminUserCounts;
    authTotal: AdminUserCounts;
  };
  credits: {
    walletsCount: number;
    totalBalanceCents: number;
    totalPaidBalanceCents?: number;
    totalSpentCents: number;
    totalWelcomeBonusCents: number;
    totalCouponRedeemedCents: number;
    totalStripeTopupCents?: number;
    totalStripeRefundedCents?: number;
    stripePaymentsCount?: number;
    couponsTotal: number;
    couponsActive: number;
    couponRedemptionsCount: number;
  };
  conversations: {
    total: number;
    last24h: number;
    last7d: number;
  };
  jobs: {
    counts: {
      total: number;
      queued: number;
      processing: number;
      uploading: number;
      completed: number;
      failed: number;
      last24h: number;
    };
    timings: {
      sampleCount: number;
      avgWaitSec: number | null;
      avgRunSec: number | null;
      avgTotalSec: number | null;
      p50RunSec: number | null;
      p90RunSec: number | null;
      byDurationMode: AdminDurationTiming[];
    };
  };
  sampleVideos?: {
    total: number;
    last24h: number;
    last7d: number;
    uniqueUsers: number;
    byVideo: AdminSampleVideoStat[];
  };
}

export interface AdminCoupon {
  id: string;
  code: string;
  amountCents: number;
  maxRedemptions: number;
  redemptionCount: number;
  isActive: boolean;
  note: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCouponRedemption {
  id: string;
  couponId: string;
  userId: string;
  code: string;
  amountCents: number;
  redeemedAt: string;
}

export interface AdminJobPayload {
  childName?: string;
  durationMode?: "15s" | "30s";
  sceneId?: string;
  lines?: string[];
  [key: string]: unknown;
}

export interface AdminJob {
  id: string;
  userId: string;
  notifyEmail: string;
  provider: string;
  status: "queued" | "processing" | "uploading" | "completed" | "failed";
  stage: string;
  progress: number;
  childName: string;
  durationMode: "15s" | "30s";
  payload?: AdminJobPayload;
  videoUrl?: string;
  attempts: number;
  maxAttempts: number;
  lockedBy: string | null;
  heartbeatAt: string | null;
  nextRetryAt: string | null;
  errorMessage: string | null;
  costCents: number;
  refundedAt: string | null;
  queuedEmailStatus: string;
  readyEmailStatus: string;
  failedEmailStatus: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  waitSec: number | null;
  runSec: number | null;
  totalSec: number | null;
}

export class AdminAuthError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AdminAuthError";
    this.status = status;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function adminFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...authHeaders,
      ...(init?.headers || {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) {
    throw new AdminAuthError(
      typeof data.error === "string" ? data.error : "Admin authorization required",
      res.status,
    );
  }
  if (!res.ok) {
    throw new Error(typeof data.error === "string" ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export interface AdminRegisteredUser {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  balanceCents: number;
  videoCount: number;
  conversationCount: number;
}

export interface AdminUserProfile {
  id: string;
  email: string | null;
  isAnonymous: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
  balanceCents: number;
  paidBalanceCents: number;
  promoBalanceCents: number;
}

export interface AdminUserConversationSummary {
  id: string;
  title: string;
  preview: string | null;
  pinned: boolean;
  archivedAt: string | null;
  metadata: ConversationMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserConversationDetail extends AdminUserConversationSummary {
  messages: ChatMessageItem[];
}

export interface AdminUserDetailResponse {
  user: AdminUserProfile;
  conversations: AdminUserConversationSummary[];
  jobs: AdminJob[];
}

export async function fetchAdminOverview(): Promise<{ overview: AdminOverview; adminEmail: string }> {
  return adminFetch<{ overview: AdminOverview; adminEmail: string }>("/api/admin/overview");
}

export async function fetchAdminRegisteredUsers(): Promise<{ users: AdminRegisteredUser[] }> {
  return adminFetch<{ users: AdminRegisteredUser[] }>("/api/admin/users");
}

export async function fetchAdminUserDetail(userId: string): Promise<AdminUserDetailResponse> {
  return adminFetch<AdminUserDetailResponse>(`/api/admin/users/${encodeURIComponent(userId)}`);
}

export async function fetchAdminUserConversation(
  userId: string,
  chatId: string,
): Promise<{ conversation: AdminUserConversationDetail }> {
  return adminFetch<{ conversation: AdminUserConversationDetail }>(
    `/api/admin/users/${encodeURIComponent(userId)}/chats/${encodeURIComponent(chatId)}`,
  );
}

export async function fetchAdminCoupons(): Promise<{
  coupons: AdminCoupon[];
  redemptions: AdminCouponRedemption[];
}> {
  return adminFetch<{ coupons: AdminCoupon[]; redemptions: AdminCouponRedemption[] }>(
    "/api/admin/coupons",
  );
}

export async function createAdminCoupons(input: {
  amountDollars: 10 | 25 | 50 | 100;
  count?: number;
  customCode?: string;
  maxRedemptions?: number;
  note?: string;
  expiresAt?: string | null;
}): Promise<{ created: AdminCoupon[] }> {
  return adminFetch<{ created: AdminCoupon[] }>("/api/admin/coupons", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function setAdminCouponActive(
  couponId: string,
  isActive: boolean,
): Promise<{ coupon: AdminCoupon }> {
  return adminFetch<{ coupon: AdminCoupon }>(`/api/admin/coupons/${encodeURIComponent(couponId)}`, {
    method: "PATCH",
    body: JSON.stringify({ isActive }),
  });
}

export interface AdminVideoSettings {
  cloudReplicateEnabled: boolean;
  cloudMinimaxEnabled: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

export async function fetchAdminSettings(): Promise<{ settings: AdminVideoSettings }> {
  return adminFetch<{ settings: AdminVideoSettings }>("/api/admin/settings");
}

export async function updateAdminSettings(input: {
  cloudReplicateEnabled: boolean;
  cloudMinimaxEnabled: boolean;
}): Promise<{
  settings: AdminVideoSettings;
  triggeredCloudWorker: boolean;
  queuedCount: number;
}> {
  return adminFetch<{
    settings: AdminVideoSettings;
    triggeredCloudWorker: boolean;
    queuedCount: number;
  }>("/api/admin/settings", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export interface AdminStripePayment {
  id: string;
  userId: string;
  userEmail: string | null;
  stripeSessionId: string;
  stripePaymentIntentId: string | null;
  stripeChargeId: string | null;
  amountCents: number;
  refundedCents: number;
  remainingPaymentCents: number;
  walletBalanceCents: number;
  walletPaidBalanceCents: number;
  walletPromoBalanceCents: number;
  maxRefundableCents: number;
  currency: string;
  status: "completed" | "partially_refunded" | "refunded";
  lastRefundId: string | null;
  lastRefundReason: string | null;
  lastRefundedBy: string | null;
  lastRefundedAt: string | null;
  createdAt: string;
}

export async function fetchAdminJobs(
  status: "all" | "queued" | "running" | "completed" | "failed" = "all",
  limit = 100,
): Promise<{ jobs: AdminJob[] }> {
  const params = new URLSearchParams({ status, limit: String(limit) });
  return adminFetch<{ jobs: AdminJob[] }>(`/api/admin/jobs?${params.toString()}`);
}

export async function fetchAdminPayments(): Promise<{
  stripeConfigured: boolean;
  payments: AdminStripePayment[];
}> {
  return adminFetch<{ stripeConfigured: boolean; payments: AdminStripePayment[] }>(
    "/api/admin/payments",
  );
}

export async function refundAdminPayment(
  paymentId: string,
  input: { amountCents: number; reason?: string },
): Promise<{
  ok: true;
  stripeRefundId: string;
  refundCents: number;
  refundedCents: number;
  status: "completed" | "partially_refunded" | "refunded";
  balanceCents: number;
  paidBalanceCents: number;
}> {
  return adminFetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}
