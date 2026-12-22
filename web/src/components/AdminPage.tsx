import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Cloud,
  Copy,
  Cpu,
  CreditCard,
  ExternalLink,
  ListChecks,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AdminAuthError,
  createAdminCoupons,
  fetchAdminCoupons,
  fetchAdminJobs,
  fetchAdminOverview,
  fetchAdminPayments,
  fetchAdminRegisteredUsers,
  fetchAdminSettings,
  refundAdminPayment,
  setAdminCouponActive,
  updateAdminSettings,
  type AdminCoupon,
  type AdminCouponRedemption,
  type AdminJob,
  type AdminOverview,
  type AdminRegisteredUser,
  type AdminStripePayment,
  type AdminVideoSettings,
} from "../api/admin";
import { ADMIN_BASE_PATH, buildAdminPath, navigateTo } from "../lib/router";
import { useAuthStore } from "../store/useAuthStore";
import { AdminUserDetailView } from "./AdminUserDetailView";
import { AuthUpgradeModal } from "./AuthUpgradeModal";

type AdminTab = "overview" | "payments" | "coupons" | "queue";
type JobFilter = "all" | "queued" | "running" | "completed" | "failed";

const DOLLAR_OPTIONS: Array<10 | 25 | 50 | 100> = [10, 25, 50, 100];
const DEFAULT_COUPON_EXPIRY_DAYS = 30;

const FEATURED_DEMO_VIDEOS = [
  {
    id: "fireplace_cabin",
    label: "Alvin · Cozy Fireplace Cabin",
    shortLabel: "Alvin (Fireplace Cabin)",
    thumbnail: "/scenes/fireplace_cabin.jpg",
  },
  {
    id: "cookie_kitchen",
    label: "Mia · Mrs. Claus's Cookie Kitchen",
    shortLabel: "Mia (Cookie Kitchen)",
    thumbnail: "/scenes/cookie_kitchen.jpg",
  },
  {
    id: "northern_lights",
    label: "Leo · Northern Lights Porch",
    shortLabel: "Leo (Northern Lights)",
    thumbnail: "/scenes/northern_lights.jpg",
  },
] as const;

const OTHER_SAMPLE_VIDEO_LABELS: Record<string, { label: string; thumbnail: string }> = {
  toy_workshop: { label: "Busy Toy Workshop", thumbnail: "/scenes/toy_workshop.jpg" },
  reindeer_stable: { label: "Reindeer Stable & Sleigh", thumbnail: "/scenes/reindeer_stable.jpg" },
  mailroom_globe: { label: "North Pole Mailroom & Globe", thumbnail: "/scenes/mailroom_globe.jpg" },
};

function getDefaultExpiresAtDate(daysFromNow = DEFAULT_COUPON_EXPIRY_DAYS): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return "—";
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  if (mins < 60) return `${mins}m ${rem}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return `${Math.max(0, diffSec)}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ status }: { status: AdminJob["status"] }) {
  const styles: Record<AdminJob["status"], string> = {
    queued: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    processing: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
    uploading: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300",
    completed: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
    failed: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ${styles[status]}`}
    >
      {status}
    </span>
  );
}

function StatCard({
  label,
  value,
  sub,
  action,
}: {
  label: string;
  value: string | number;
  sub?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{sub}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function AdminPage({ userId = null }: { userId?: string | null }) {
  const initAuth = useAuthStore((s) => s.initAuth);
  const authInitialized = useAuthStore((s) => s.initialized);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const userEmail = useAuthStore((s) => s.email);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);
  const signOut = useAuthStore((s) => s.signOut);

  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [authError, setAuthError] = useState<{ status: number; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [redemptions, setRedemptions] = useState<AdminCouponRedemption[]>([]);
  const [payments, setPayments] = useState<AdminStripePayment[]>([]);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [refundTarget, setRefundTarget] = useState<AdminStripePayment | null>(null);
  const [refundDollarsInput, setRefundDollarsInput] = useState("");
  const [refundReasonInput, setRefundReasonInput] = useState("");
  const [refunding, setRefunding] = useState(false);
  const [refundNotice, setRefundNotice] = useState<string | null>(null);
  const [jobs, setJobs] = useState<AdminJob[]>([]);
  const [jobFilter, setJobFilter] = useState<JobFilter>("all");
  const [videoSettings, setVideoSettings] = useState<AdminVideoSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // Registered users modal state
  const [registeredUsersOpen, setRegisteredUsersOpen] = useState(false);
  const [registeredUsers, setRegisteredUsers] = useState<AdminRegisteredUser[]>([]);
  const [registeredUsersLoading, setRegisteredUsersLoading] = useState(false);
  const [registeredUsersError, setRegisteredUsersError] = useState<string | null>(null);
  const [registeredUsersSearch, setRegisteredUsersSearch] = useState("");

  // Coupon generator state
  const [amountDollars, setAmountDollars] = useState<10 | 25 | 50 | 100>(25);
  const [count, setCount] = useState<number>(1);
  const [customCode, setCustomCode] = useState<string>("");
  const [maxRedemptions, setMaxRedemptions] = useState<number>(1);
  const [note, setNote] = useState<string>("");
  const [expiresAt, setExpiresAt] = useState<string>(() => getDefaultExpiresAtDate());
  const [creatingCoupons, setCreatingCoupons] = useState(false);
  const [newlyCreated, setNewlyCreated] = useState<AdminCoupon[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [couponSearch, setCouponSearch] = useState<string>("");
  const [togglingCouponId, setTogglingCouponId] = useState<string | null>(null);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  const loadAll = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      setAuthError(null);

      try {
        const [ovRes, cpRes, jobsRes, settingsRes, payRes] = await Promise.all([
          fetchAdminOverview(),
          fetchAdminCoupons(),
          fetchAdminJobs(jobFilter, 100),
          fetchAdminSettings(),
          fetchAdminPayments(),
        ]);
        setOverview(ovRes.overview);
        setAdminEmail(ovRes.adminEmail);
        setCoupons(cpRes.coupons);
        setRedemptions(cpRes.redemptions);
        setJobs(jobsRes.jobs);
        setVideoSettings(settingsRes.settings);
        setPayments(payRes.payments);
        setStripeConfigured(payRes.stripeConfigured);
      } catch (err) {
        if (err instanceof AdminAuthError) {
          setAuthError({ status: err.status, message: err.message });
        } else {
          setError(err instanceof Error ? err.message : "Failed to load admin data");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [jobFilter],
  );

  useEffect(() => {
    if (!authInitialized) return;
    if (isAnonymous) {
      setLoading(false);
      setAuthError({ status: 401, message: "Please sign in with an authorized admin email." });
      return;
    }
    if (userId) {
      setLoading(false);
      setAuthError(null);
      return;
    }
    void loadAll(false);
  }, [authInitialized, isAnonymous, userEmail, userId, loadAll]);

  useEffect(() => {
    if (!autoRefresh || authError || isAnonymous || userId) return;
    const timer = window.setInterval(() => {
      void loadAll(true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, authError, isAnonymous, userId, loadAll]);

  const handleGenerateCoupons = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingCoupons(true);
    setError(null);
    try {
      const res = await createAdminCoupons({
        amountDollars,
        count: customCode.trim() ? 1 : count,
        customCode: customCode.trim() || undefined,
        maxRedemptions,
        note: note.trim() || undefined,
        expiresAt: expiresAt.trim() || undefined,
      });
      setNewlyCreated(res.created);
      setCustomCode("");
      setNote("");
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create coupon");
    } finally {
      setCreatingCoupons(false);
    }
  };

  const handleToggleCoupon = async (coupon: AdminCoupon) => {
    setTogglingCouponId(coupon.id);
    setError(null);
    try {
      const { coupon: updated } = await setAdminCouponActive(coupon.id, !coupon.isActive);
      setCoupons((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update coupon");
    } finally {
      setTogglingCouponId(null);
    }
  };

  const handleToggleProvider = async (provider: "replicate" | "minimax", checked: boolean) => {
    if (!videoSettings || savingSettings) return;
    const nextReplicate = provider === "replicate" ? checked : videoSettings.cloudReplicateEnabled;
    const nextMinimax = provider === "minimax" ? checked : videoSettings.cloudMinimaxEnabled;

    setSavingSettings(true);
    setError(null);
    setSettingsNotice(null);

    try {
      const res = await updateAdminSettings({
        cloudReplicateEnabled: nextReplicate,
        cloudMinimaxEnabled: nextMinimax,
      });
      setVideoSettings(res.settings);

      if (res.triggeredCloudWorker) {
        setSettingsNotice(
          `Saved — kicked off cloud worker to drain ${res.queuedCount} queued ${res.queuedCount === 1 ? "job" : "jobs"}.`,
        );
      } else if (nextReplicate || nextMinimax) {
        setSettingsNotice("Saved — new jobs will automatically run on the cloud worker.");
      } else {
        setSettingsNotice(
          "Saved — cloud off. New jobs stay queued for your local ComfyUI worker.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save video provider settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const renderProviderRoutingCard = () => {
    if (!videoSettings) return null;
    const rep = videoSettings.cloudReplicateEnabled;
    const mm = videoSettings.cloudMinimaxEnabled;
    const cloudActive = rep || mm;

    const modeBadge =
      rep && mm
        ? {
            label: "Cloud: Replicate (Primary) -> MiniMax (Failover)",
            cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
          }
        : rep
          ? {
              label: "Cloud: Replicate",
              cls: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
            }
          : mm
            ? {
                label: "Cloud: MiniMax",
                cls: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
              }
            : {
                label: "Local Queue (ComfyUI)",
                cls: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
              };

    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {cloudActive ? (
              <Cloud className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            ) : (
              <Cpu className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            )}
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Video Provider Routing
            </h3>
            {savingSettings && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
            )}
          </div>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${modeBadge.cls}`}
          >
            {modeBadge.label}
          </span>
        </div>

        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          {cloudActive
            ? "New jobs are automatically dispatched to the GitHub Actions cloud worker. When both are enabled, Replicate runs first and MiniMax acts as automatic failover."
            : "Both cloud providers are unchecked. New jobs stay queued in Supabase until you run .\\start-local-worker.ps1 to render locally with ComfyUI."}
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
              rep
                ? "border-sky-300 bg-sky-50/60 dark:border-sky-800 dark:bg-sky-950/30"
                : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
            } ${savingSettings ? "pointer-events-none opacity-70" : ""}`}
          >
            <input
              type="checkbox"
              checked={rep}
              disabled={savingSettings}
              onChange={(e) => void handleToggleProvider("replicate", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                <span>Replicate</span>
                {rep && mm && (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                    Primary
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Cloud GPU · Faster &amp; lower cost
              </div>
            </div>
          </label>

          <label
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
              mm
                ? "border-sky-300 bg-sky-50/60 dark:border-sky-800 dark:bg-sky-950/30"
                : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
            } ${savingSettings ? "pointer-events-none opacity-70" : ""}`}
          >
            <input
              type="checkbox"
              checked={mm}
              disabled={savingSettings}
              onChange={(e) => void handleToggleProvider("minimax", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                <span>MiniMax</span>
                {rep && mm && (
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Failover
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Direct MiniMax API · Automatic failover if Replicate errors
              </div>
            </div>
          </label>
        </div>

        {(settingsNotice || videoSettings.updatedAt) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-emerald-700 dark:text-emerald-400">
              {settingsNotice ?? ""}
            </span>
            {videoSettings.updatedAt && (
              <span className="text-slate-400 dark:text-slate-500">
                Updated {formatRelativeTime(videoSettings.updatedAt)}
                {videoSettings.updatedBy ? ` by ${videoSettings.updatedBy}` : ""}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  const handleOpenRefund = (payment: AdminStripePayment) => {
    setRefundTarget(payment);
    setRefundDollarsInput((payment.maxRefundableCents / 100).toFixed(2));
    setRefundReasonInput("");
    setRefundNotice(null);
    setError(null);
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const parsed = Number.parseFloat(refundDollarsInput);
    const amountCents = Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
    if (amountCents <= 0 || amountCents > refundTarget.maxRefundableCents) {
      setError(
        `Enter an amount between $0.01 and ${formatUsd(refundTarget.maxRefundableCents)}.`,
      );
      return;
    }

    setRefunding(true);
    setError(null);
    setRefundNotice(null);
    try {
      const res = await refundAdminPayment(refundTarget.id, {
        amountCents,
        reason: refundReasonInput.trim() || undefined,
      });
      setRefundNotice(
        `Refunded ${formatUsd(res.refundCents)} to card (Stripe ID: ${res.stripeRefundId}).`,
      );
      setRefundTarget(null);
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to issue Stripe refund");
    } finally {
      setRefunding(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(key);
      window.setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const loadRegisteredUsers = useCallback(async () => {
    setRegisteredUsersLoading(true);
    setRegisteredUsersError(null);
    try {
      const res = await fetchAdminRegisteredUsers();
      setRegisteredUsers(res.users);
    } catch (err) {
      if (err instanceof AdminAuthError) {
        setRegisteredUsersOpen(false);
        setAuthError({ status: err.status, message: err.message });
      } else {
        setRegisteredUsersError(
          err instanceof Error ? err.message : "Failed to load registered user emails",
        );
      }
    } finally {
      setRegisteredUsersLoading(false);
    }
  }, []);

  const handleOpenRegisteredUsers = () => {
    setRegisteredUsersOpen(true);
    setRegisteredUsersSearch("");
    void loadRegisteredUsers();
  };

  useEffect(() => {
    if (!registeredUsersOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setRegisteredUsersOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [registeredUsersOpen]);

  const filteredRegisteredUsers = useMemo(() => {
    const q = registeredUsersSearch.trim().toLowerCase();
    if (!q) return registeredUsers;
    return registeredUsers.filter(
      (u) => u.email.toLowerCase().includes(q) || u.id.toLowerCase().includes(q),
    );
  }, [registeredUsers, registeredUsersSearch]);

  const filteredCoupons = useMemo(() => {
    const q = couponSearch.trim().toLowerCase();
    if (!q) return coupons;
    return coupons.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        (c.note && c.note.toLowerCase().includes(q)) ||
        formatUsd(c.amountCents).includes(q),
    );
  }, [coupons, couponSearch]);

  // Loading auth state
  if (!authInitialized || (!userId && loading && !overview && !authError)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="text-sm font-medium">Loading Admin Console...</span>
        </div>
      </div>
    );
  }

  // Auth / authorization gate
  if (authError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
                Admin Access Required
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Santa&apos;s Video Workshop Console
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">{authError.message}</p>

          {userEmail && !isAnonymous && (
            <p className="mt-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Signed in as <span className="font-mono font-medium">{userEmail}</span>
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2">
            {isAnonymous ? (
              <button
                type="button"
                onClick={() => openUpgradeModal(null)}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700"
              >
                <LogIn className="h-4 w-4" />
                Sign In
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <LogOut className="h-4 w-4" />
                Switch Account
              </button>
            )}
            <a
              href="/"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Workshop
            </a>
          </div>
        </div>
        <AuthUpgradeModal />
      </div>
    );
  }

  // User detail sub-route: /claus/users/:userId
  if (userId) {
    return (
      <>
        <AdminUserDetailView
          userId={userId}
          adminEmail={adminEmail ?? userEmail}
          onBack={() => navigateTo(ADMIN_BASE_PATH)}
          onAuthError={setAuthError}
        />
        <AuthUpgradeModal />
      </>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Workshop
            </a>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-rose-600 dark:text-rose-400" />
              <h1 className="text-base font-bold sm:text-lg">Santa Admin</h1>
            </div>
            {adminEmail && (
              <span className="hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600 sm:inline-block dark:bg-slate-800 dark:text-slate-300">
                {adminEmail}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              Auto (10s)
            </label>
            <button
              type="button"
              onClick={() => void loadAll(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 px-4 sm:px-6">
          {(
            [
              { id: "overview", label: "Overview & Users", icon: Users },
              {
                id: "payments",
                label: `Card Payments (${payments.length})`,
                icon: CreditCard,
              },
              {
                id: "coupons",
                label: `Coupons (${coupons.length})`,
                icon: Ticket,
              },
              {
                id: "queue",
                label: `Task Queue (${overview ? overview.jobs.counts.queued + overview.jobs.counts.processing + overview.jobs.counts.uploading : 0} active)`,
                icon: ListChecks,
              },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "border-rose-600 text-rose-600 dark:border-rose-400 dark:text-rose-400"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* TAB 1: OVERVIEW & USERS */}
        {tab === "overview" && overview && (
          <div className="space-y-6">
            {/* Users */}
            <section>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Santa Users
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <StatCard
                  label="Total Santa Users"
                  value={overview.users.santa.total}
                  sub={`+${overview.users.santa.newLast24h} (24h) · +${overview.users.santa.newLast7d} (7d)`}
                />
                <StatCard
                  label="Landing Visitors"
                  value={overview.users.santa.landingVisitors ?? 0}
                  sub={`+${overview.users.santa.landingVisitorsLast24h ?? 0} (24h) · +${overview.users.santa.landingVisitorsLast7d ?? 0} (7d) · ${overview.users.santa.landingOnlyGuests ?? 0} browse-only`}
                />
                <StatCard
                  label="Registered Users"
                  value={overview.users.santa.registered}
                  sub={
                    overview.users.santa.total > 0
                      ? `${Math.round((overview.users.santa.registered / overview.users.santa.total) * 100)}% of Santa users`
                      : "0%"
                  }
                  action={
                    <button
                      type="button"
                      onClick={handleOpenRegisteredUsers}
                      className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700 hover:underline dark:text-rose-400 dark:hover:text-rose-300"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      View emails
                    </button>
                  }
                />
                <StatCard
                  label="Guest & Active"
                  value={`${overview.users.santa.guest} guest`}
                  sub={`Active: ${overview.users.santa.activeLast24h ?? 0} (24h) · ${overview.users.santa.activeLast7d ?? 0} (7d)`}
                />
                <StatCard
                  label="Shared Auth (All Apps)"
                  value={overview.users.authTotal.total}
                  sub={`+${overview.users.authTotal.newLast24h} (24h) · +${overview.users.authTotal.newLast7d} (7d) · ${overview.users.authTotal.registered} reg · ${overview.users.authTotal.guest} guest`}
                />
              </div>
            </section>

            {/* Credits, Coupons & Chats */}
            <section>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Credits, Coupons &amp; Chats
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard
                  label="Wallet Balance (Total)"
                  value={formatUsd(overview.credits.totalBalanceCents)}
                  sub={`${overview.credits.walletsCount} wallets · Card: ${formatUsd(overview.credits.totalPaidBalanceCents ?? 0)}`}
                />
                <StatCard
                  label="Card Top-Ups (Stripe)"
                  value={formatUsd(overview.credits.totalStripeTopupCents ?? 0)}
                  sub={`${overview.credits.stripePaymentsCount ?? 0} payments · Refunded: ${formatUsd(overview.credits.totalStripeRefundedCents ?? 0)}`}
                />
                <StatCard
                  label="Net Video Spend"
                  value={formatUsd(overview.credits.totalSpentCents)}
                  sub={`Welcome: ${formatUsd(overview.credits.totalWelcomeBonusCents)} · Coupons: ${formatUsd(overview.credits.totalCouponRedeemedCents)}`}
                />
                <StatCard
                  label="Santa Conversations"
                  value={overview.conversations.total}
                  sub={`${overview.conversations.last24h} (24h) · ${overview.conversations.last7d} (7d)`}
                />
              </div>
            </section>

            {/* Demo Video Clicks */}
            {(() => {
              const sv = overview.sampleVideos;
              const statsById = new Map((sv?.byVideo ?? []).map((row) => [row.videoId, row]));
              const featuredIds = new Set<string>(FEATURED_DEMO_VIDEOS.map((v) => v.id));
              const extraVideos = (sv?.byVideo ?? []).filter(
                (row) => !featuredIds.has(row.videoId) && row.total > 0,
              );

              return (
                <section>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <Play className="h-3.5 w-3.5 text-rose-500" />
                      Demo Video Clicks
                    </h2>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Total:{" "}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {sv?.total ?? 0}
                      </span>
                      {" · "}24h:{" "}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {sv?.last24h ?? 0}
                      </span>
                      {" · "}7d:{" "}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {sv?.last7d ?? 0}
                      </span>
                      {" · "}Unique users:{" "}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {sv?.uniqueUsers ?? 0}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {FEATURED_DEMO_VIDEOS.map((demo) => {
                      const row = statsById.get(demo.id);
                      const total = row?.total ?? 0;
                      const last24h = row?.last24h ?? 0;
                      const last7d = row?.last7d ?? 0;
                      const uniqueUsers = row?.uniqueUsers ?? 0;
                      const starterClicks = row?.starterClicks ?? 0;
                      const scenePickerClicks = row?.scenePickerClicks ?? 0;

                      return (
                        <div
                          key={demo.id}
                          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70"
                        >
                          <img
                            src={demo.thumbnail}
                            alt={demo.label}
                            className="h-14 w-11 shrink-0 rounded-lg object-cover object-top ring-1 ring-slate-200 dark:ring-slate-700"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-slate-600 dark:text-slate-300">
                              {demo.label}
                            </div>
                            <div className="mt-0.5 flex items-baseline gap-2">
                              <span className="text-2xl font-bold text-slate-900 dark:text-white">
                                {total}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {total === 1 ? "click" : "clicks"}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              +{last24h} (24h) · +{last7d} (7d) · {uniqueUsers} unique
                            </div>
                            {scenePickerClicks > 0 && (
                              <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                                Starter: {starterClicks} · Scene Picker: {scenePickerClicks}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {extraVideos.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium">Other scene previews:</span>
                      {extraVideos.map((row) => {
                        const meta = OTHER_SAMPLE_VIDEO_LABELS[row.videoId];
                        return (
                          <span
                            key={row.videoId}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                          >
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                              {meta?.label ?? row.videoId}
                            </span>
                            <span>
                              {row.total} (+{row.last24h} 24h)
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })()}

            {/* Video Provider Routing */}
            {renderProviderRoutingCard()}

            {/* Task Queue & Timings */}
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Task Queue Summary
                </h3>
                <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-amber-50 p-3 dark:bg-amber-950/30">
                    <div className="text-xl font-bold text-amber-700 dark:text-amber-300">
                      {overview.jobs.counts.queued}
                    </div>
                    <div className="text-xs text-amber-700/80 dark:text-amber-300/80">Queued</div>
                  </div>
                  <div className="rounded-lg bg-sky-50 p-3 dark:bg-sky-950/30">
                    <div className="text-xl font-bold text-sky-700 dark:text-sky-300">
                      {overview.jobs.counts.processing + overview.jobs.counts.uploading}
                    </div>
                    <div className="text-xs text-sky-700/80 dark:text-sky-300/80">Running</div>
                  </div>
                  <div className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-950/30">
                    <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300">
                      {overview.jobs.counts.completed}
                    </div>
                    <div className="text-xs text-emerald-700/80 dark:text-emerald-300/80">
                      Completed
                    </div>
                  </div>
                  <div className="rounded-lg bg-rose-50 p-3 dark:bg-rose-950/30">
                    <div className="text-xl font-bold text-rose-700 dark:text-rose-300">
                      {overview.jobs.counts.failed}
                    </div>
                    <div className="text-xs text-rose-700/80 dark:text-rose-300/80">Failed</div>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
                    <div className="text-xl font-bold">{overview.jobs.counts.last24h}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Last 24h</div>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
                    <div className="text-xl font-bold">{overview.jobs.counts.total}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">All Time</div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <Clock className="h-4 w-4 text-slate-400" />
                    Render &amp; Wait Timings
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {overview.jobs.timings.sampleCount} completed jobs
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Avg Wait</div>
                    <div className="text-lg font-bold">
                      {formatDuration(overview.jobs.timings.avgWaitSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Avg Run</div>
                    <div className="text-lg font-bold">
                      {formatDuration(overview.jobs.timings.avgRunSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">Median Run</div>
                    <div className="text-lg font-bold">
                      {formatDuration(overview.jobs.timings.p50RunSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">P90 Run</div>
                    <div className="text-lg font-bold">
                      {formatDuration(overview.jobs.timings.p90RunSec)}
                    </div>
                  </div>
                </div>

                {overview.jobs.timings.byDurationMode.length > 0 && (
                  <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="text-slate-500 dark:text-slate-400">
                          <th className="pb-1.5 font-medium">Length</th>
                          <th className="pb-1.5 font-medium">Jobs</th>
                          <th className="pb-1.5 font-medium">Avg Wait</th>
                          <th className="pb-1.5 font-medium">Avg Run</th>
                          <th className="pb-1.5 font-medium">Median Run</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overview.jobs.timings.byDurationMode.map((row) => (
                          <tr key={row.durationMode}>
                            <td className="py-1.5 font-mono font-semibold">{row.durationMode}</td>
                            <td className="py-1.5">{row.completedCount}</td>
                            <td className="py-1.5">{formatDuration(row.avgWaitSec)}</td>
                            <td className="py-1.5">{formatDuration(row.avgRunSec)}</td>
                            <td className="py-1.5">{formatDuration(row.p50RunSec)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: COUPONS */}
        {tab === "coupons" && (
          <div className="space-y-6">
            {/* Generator Form */}
            <form
              onSubmit={handleGenerateCoupons}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70"
            >
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Generate Coupon Codes
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
                <div className="lg:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Value
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    {DOLLAR_OPTIONS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAmountDollars(amt)}
                        className={`flex-1 rounded-lg border px-2 py-2 text-sm font-semibold transition-colors ${
                          amountDollars === amt
                            ? "border-rose-600 bg-rose-600 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                      >
                        ${amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Count (1–50)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    disabled={Boolean(customCode.trim())}
                    value={customCode.trim() ? 1 : count}
                    onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Custom Code (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    placeholder="HOHOHO"
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase())}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Max Uses / Code
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={maxRedemptions}
                    onChange={(e) => setMaxRedemptions(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Expires (optional)
                  </label>
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Note / Campaign Label (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="e.g., Friends & Family Beta, Partner promo..."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingCoupons}
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {creatingCoupons ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  Generate {customCode.trim() ? "Custom Code" : `${count} Code${count > 1 ? "s" : ""}`}
                </button>
              </div>
            </form>

            {/* Newly Created Banner */}
            {newlyCreated.length > 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    Created {newlyCreated.length} coupon{newlyCreated.length > 1 ? "s" : ""} (
                    {formatUsd(newlyCreated[0].amountCents)} each)
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(newlyCreated.map((c) => c.code).join("\n"), "__all__")
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                  >
                    {copiedCode === "__all__" ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedCode === "__all__" ? "Copied All" : "Copy All"}
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {newlyCreated.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void handleCopy(c.code, c.code)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-mono text-sm font-bold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                    >
                      {c.code}
                      {copiedCode === c.code ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 opacity-60" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Existing Coupons Table */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h3 className="text-sm font-semibold">All Coupons ({filteredCoupons.length})</h3>
                <input
                  type="search"
                  placeholder="Search code or note..."
                  value={couponSearch}
                  onChange={(e) => setCouponSearch(e.target.value)}
                  className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Code</th>
                      <th className="px-4 py-2.5 font-medium">Value</th>
                      <th className="px-4 py-2.5 font-medium">Used</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 font-medium">Note</th>
                      <th className="px-4 py-2.5 font-medium">Expires</th>
                      <th className="px-4 py-2.5 font-medium">Created</th>
                      <th className="px-4 py-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCoupons.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                          No coupons found.
                        </td>
                      </tr>
                    ) : (
                      filteredCoupons.map((c) => {
                        const isExpired = Boolean(c.expiresAt && Date.parse(c.expiresAt) < Date.now());
                        const isExhausted = c.redemptionCount >= c.maxRedemptions;
                        const statusLabel = !c.isActive
                          ? "Disabled"
                          : isExpired
                            ? "Expired"
                            : isExhausted
                              ? "Used Up"
                              : "Active";
                        const statusClass = !c.isActive
                          ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          : isExpired || isExhausted
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";

                        return (
                          <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-4 py-2.5">
                              <button
                                type="button"
                                onClick={() => void handleCopy(c.code, c.id)}
                                className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900 hover:text-rose-600 dark:text-white"
                                title="Copy code"
                              >
                                {c.code}
                                {copiedCode === c.id ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3 opacity-40" />
                                )}
                              </button>
                            </td>
                            <td className="px-4 py-2.5 font-medium">{formatUsd(c.amountCents)}</td>
                            <td className="px-4 py-2.5 font-mono">
                              {c.redemptionCount} / {c.maxRedemptions}
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${statusClass}`}
                              >
                                {statusLabel}
                              </span>
                            </td>
                            <td className="max-w-[200px] truncate px-4 py-2.5 text-slate-600 dark:text-slate-300">
                              {c.note || "—"}
                            </td>
                            <td className="px-4 py-2.5 text-slate-500">
                              {c.expiresAt ? formatDateTime(c.expiresAt) : "Never"}
                            </td>
                            <td className="px-4 py-2.5 text-slate-500">
                              {formatDateTime(c.createdAt)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={togglingCouponId === c.id}
                                onClick={() => void handleToggleCoupon(c)}
                                className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                {c.isActive ? "Disable" : "Enable"}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Redemptions */}
            {redemptions.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
                <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                  <h3 className="text-sm font-semibold">
                    Recent Redemptions ({redemptions.length})
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Code</th>
                        <th className="px-4 py-2.5 font-medium">Value</th>
                        <th className="px-4 py-2.5 font-medium">User ID</th>
                        <th className="px-4 py-2.5 font-medium">Redeemed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {redemptions.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-2 font-mono font-semibold">{r.code}</td>
                          <td className="px-4 py-2">{formatUsd(r.amountCents)}</td>
                          <td className="px-4 py-2 font-mono text-slate-500">
                            <a
                              href={buildAdminPath(r.userId)}
                              onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                                e.preventDefault();
                                navigateTo(buildAdminPath(r.userId));
                              }}
                              className="text-rose-600 hover:underline dark:text-rose-400"
                            >
                              {r.userId}
                            </a>
                          </td>
                          <td className="px-4 py-2 text-slate-500">
                            {formatDateTime(r.redeemedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: TASK QUEUE */}
        {tab === "queue" && (
          <div className="space-y-4">
            {renderProviderRoutingCard()}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(["all", "queued", "running", "completed", "failed"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setJobFilter(f)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      jobFilter === f
                        ? "bg-rose-600 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Showing {jobs.length} most recent tasks
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Child / Created</th>
                    <th className="px-4 py-2.5 font-medium">User</th>
                    <th className="px-4 py-2.5 font-medium">Mode / Provider</th>
                    <th className="px-4 py-2.5 font-medium">Status &amp; Stage</th>
                    <th className="px-4 py-2.5 font-medium">Wait</th>
                    <th className="px-4 py-2.5 font-medium">Run</th>
                    <th className="px-4 py-2.5 font-medium">Total</th>
                    <th className="px-4 py-2.5 font-medium">Worker / Attempts</th>
                    <th className="px-4 py-2.5 font-medium">Cost</th>
                    <th className="px-4 py-2.5 text-right font-medium">Video</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {jobs.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                        No jobs match this filter.
                      </td>
                    </tr>
                  ) : (
                    jobs.map((job) => (
                      <tr key={job.id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {job.childName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500" title={job.createdAt}>
                            {formatDateTime(job.createdAt)} ({formatRelativeTime(job.createdAt)})
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                            {job.id.slice(0, 8)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                          <a
                            href={buildAdminPath(job.userId)}
                            onClick={(e) => {
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                              e.preventDefault();
                              navigateTo(buildAdminPath(job.userId));
                            }}
                            className="font-medium text-rose-600 hover:underline dark:text-rose-400"
                          >
                            {job.notifyEmail}
                          </a>
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold dark:bg-slate-800">
                            {job.durationMode}
                          </span>
                          <div className="mt-1 text-[11px] text-slate-500">{job.provider}</div>
                        </td>
                        <td className="min-w-[180px] px-4 py-3">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={job.status} />
                            {(job.status === "processing" || job.status === "uploading") && (
                              <span className="font-mono text-[11px] text-slate-500">
                                {job.progress}%
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                            {job.stage}
                          </div>
                          {job.errorMessage && (
                            <div className="mt-1.5 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                              {job.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono">
                          {formatDuration(job.waitSec)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold">
                          {formatDuration(job.runSec)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-500">
                          {formatDuration(job.totalSec)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono">
                            {job.attempts} / {job.maxAttempts}
                          </div>
                          {job.lockedBy && (
                            <div className="mt-0.5 max-w-[140px] truncate text-[11px] text-slate-500" title={job.lockedBy}>
                              {job.lockedBy}
                            </div>
                          )}
                          {job.heartbeatAt && (job.status === "processing" || job.status === "uploading") && (
                            <div className="mt-0.5 text-[10px] text-slate-400">
                              hb {formatRelativeTime(job.heartbeatAt)}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div>{formatUsd(job.costCents)}</div>
                          {job.refundedAt && (
                            <span className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Refunded
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {job.status === "completed" ? (
                            <a
                              href={`/video/${encodeURIComponent(job.id)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              Watch
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {/* TAB: CARD PAYMENTS & REFUNDS */}
        {tab === "payments" && (
          <div className="space-y-4">
            {!stripeConfigured && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <strong>STRIPE_SECRET_KEY</strong> is not configured on the Worker yet. Set{" "}
                <code className="font-mono">STRIPE_SECRET_KEY</code> and{" "}
                <code className="font-mono">STRIPE_WEBHOOK_SECRET</code> to enable card top-ups and
                refunds.
              </div>
            )}

            {refundNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                {refundNotice}
              </div>
            )}

            {refundTarget && (
              <form
                onSubmit={handleSubmitRefund}
                className="rounded-xl border border-rose-200 bg-white p-5 shadow-xs dark:border-rose-900/60 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Issue Card-Only Refund
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      User: <strong>{refundTarget.userEmail || refundTarget.userId}</strong> · Paid:{" "}
                      {formatUsd(refundTarget.amountCents)} · Max refundable card credits:{" "}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {formatUsd(refundTarget.maxRefundableCents)}
                      </strong>{" "}
                      (promo/coupon credits of {formatUsd(refundTarget.walletPromoBalanceCents)} stay
                      untouched and cannot be refunded to a card).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRefundTarget(null)}
                    disabled={refunding}
                    className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Refund Amount (USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={(refundTarget.maxRefundableCents / 100).toFixed(2)}
                      value={refundDollarsInput}
                      onChange={(e) => setRefundDollarsInput(e.target.value)}
                      required
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Reason (optional)
                    </label>
                    <input
                      type="text"
                      value={refundReasonInput}
                      onChange={(e) => setRefundReasonInput(e.target.value)}
                      placeholder="e.g. Customer requested refund for unused card credits"
                      maxLength={300}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                </div>

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRefundTarget(null)}
                    disabled={refunding}
                    className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={refunding}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {refunding ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    Refund to Card via Stripe
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Paid</th>
                    <th className="px-4 py-3">Refunded</th>
                    <th className="px-4 py-3">Wallet Split (Card / Promo)</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {payments.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                      >
                        No Stripe credit card payments yet.
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                          <div>{formatDateTime(p.createdAt)}</div>
                          {p.stripePaymentIntentId && (
                            <div className="font-mono text-[10px] text-slate-400">
                              {p.stripePaymentIntentId}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <a
                            href={buildAdminPath(p.userId)}
                            onClick={(e) => {
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                              e.preventDefault();
                              navigateTo(buildAdminPath(p.userId));
                            }}
                            className="block group"
                          >
                            <div className="font-medium text-rose-600 group-hover:underline dark:text-rose-400">
                              {p.userEmail || "—"}
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">{p.userId}</div>
                          </a>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                          {formatUsd(p.amountCents)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                          <div>{formatUsd(p.refundedCents)}</div>
                          {p.lastRefundedAt && (
                            <div className="text-[10px] text-slate-400">
                              {formatRelativeTime(p.lastRefundedAt)}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-mono text-slate-900 dark:text-white">
                            Card: {formatUsd(p.walletPaidBalanceCents)}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            Promo: {formatUsd(p.walletPromoBalanceCents)} · Total:{" "}
                            {formatUsd(p.walletBalanceCents)}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              p.status === "completed"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : p.status === "partially_refunded"
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                  : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {p.status.replace("_", " ")}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {p.maxRefundableCents > 0 ? (
                            <button
                              type="button"
                              onClick={() => handleOpenRefund(p)}
                              disabled={!stripeConfigured}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Refund (max {formatUsd(p.maxRefundableCents)})
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {p.remainingPaymentCents <= 0 ? "Fully refunded" : "No card balance"}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {registeredUsersOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setRegisteredUsersOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="registered-users-modal-title"
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                <h2
                  id="registered-users-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  Registered Santa Users
                </h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {registeredUsersLoading && registeredUsers.length === 0
                    ? (overview?.users.santa.registered ?? 0)
                    : filteredRegisteredUsers.length}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {filteredRegisteredUsers.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        filteredRegisteredUsers.map((u) => u.email).join("\n"),
                        "all-user-emails",
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copiedCode === "all-user-emails" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy all emails
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadRegisteredUsers()}
                  disabled={registeredUsersLoading}
                  title="Refresh list"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${registeredUsersLoading ? "animate-spin" : ""}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setRegisteredUsersOpen(false)}
                  aria-label="Close"
                  className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={registeredUsersSearch}
                  onChange={(e) => setRegisteredUsersSearch(e.target.value)}
                  placeholder="Filter by email..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:bg-slate-950"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {registeredUsersError && (
                <div className="m-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{registeredUsersError}</span>
                </div>
              )}

              {registeredUsersLoading && registeredUsers.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading registered users...
                </div>
              ) : filteredRegisteredUsers.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  {registeredUsers.length === 0
                    ? "No registered Santa users yet."
                    : "No users match your search."}
                </div>
              ) : (
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
                  <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-2.5">Email</th>
                      <th className="px-4 py-2.5">Signed Up</th>
                      <th className="px-4 py-2.5">Last Sign-In</th>
                      <th className="px-4 py-2.5 text-right">Videos / Chats / Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredRegisteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-2.5">
                          <div className="flex items-center gap-2">
                            <a
                              href={buildAdminPath(u.id)}
                              onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                                e.preventDefault();
                                setRegisteredUsersOpen(false);
                                navigateTo(buildAdminPath(u.id));
                              }}
                              className="font-mono font-medium text-rose-600 hover:text-rose-700 hover:underline dark:text-rose-400 dark:hover:text-rose-300"
                            >
                              {u.email}
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleCopy(u.email, `user-email-${u.id}`)}
                              title="Copy email"
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              {copiedCode === `user-email-${u.id}` ? (
                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-600 dark:text-slate-300">
                          {formatDateTime(u.createdAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-500 dark:text-slate-400">
                          {formatRelativeTime(u.lastSignInAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                          {u.videoCount}v · {u.conversationCount}c · {formatUsd(u.balanceCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      <AuthUpgradeModal />
    </div>
  );
}

export default AdminPage;
