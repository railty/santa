import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Film,
  Loader2,
  MessageSquare,
  Pin,
  RefreshCw,
  Shield,
  Sparkles,
  User,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AdminAuthError,
  fetchAdminUserConversation,
  fetchAdminUserDetail,
  type AdminJob,
  type AdminUserConversationDetail,
  type AdminUserConversationSummary,
  type AdminUserProfile,
} from "../api/admin";
import type { ChatMessageItem } from "../types";

type UserDetailTab = "chats" | "videos";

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

function formatDateTime(iso: string | number | null | undefined): string {
  if (iso === null || iso === undefined) return "—";
  const ts = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function JobStatusBadge({ status }: { status: AdminJob["status"] }) {
  const styles: Record<AdminJob["status"], string> = {
    queued: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    processing: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
    uploading: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300",
    completed: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
    failed: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${styles[status]}`}
    >
      {status}
    </span>
  );
}

interface AdminUserDetailViewProps {
  userId: string;
  adminEmail: string | null;
  onBack: () => void;
  onAuthError: (err: { status: number; message: string }) => void;
}

export function AdminUserDetailView({
  userId,
  adminEmail,
  onBack,
  onAuthError,
}: AdminUserDetailViewProps) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [user, setUser] = useState<AdminUserProfile | null>(null);
  const [conversations, setConversations] = useState<AdminUserConversationSummary[]>([]);
  const [jobs, setJobs] = useState<AdminJob[]>([]);

  const [tab, setTab] = useState<UserDetailTab>("chats");
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [chatDetail, setChatDetail] = useState<AdminUserConversationDetail | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatCacheRef = useRef<Map<string, AdminUserConversationDetail>>(new Map());

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const loadUser = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      chatCacheRef.current.clear();

      try {
        const res = await fetchAdminUserDetail(userId);
        setUser(res.user);
        setConversations(res.conversations);
        setJobs(res.jobs);

        setSelectedChatId((prev) => {
          if (prev && res.conversations.some((c) => c.id === prev)) return prev;
          return res.conversations[0]?.id ?? null;
        });
        setSelectedJobId((prev) => {
          if (prev && res.jobs.some((j) => j.id === prev)) return prev;
          return res.jobs[0]?.id ?? null;
        });

        if (!silent) {
          if (res.conversations.length === 0 && res.jobs.length > 0) {
            setTab("videos");
          } else {
            setTab("chats");
          }
        }
      } catch (err) {
        if (err instanceof AdminAuthError) {
          onAuthError({ status: err.status, message: err.message });
        } else {
          setError(err instanceof Error ? err.message : "Failed to load user details.");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId, onAuthError],
  );

  useEffect(() => {
    setChatDetail(null);
    setSelectedChatId(null);
    setSelectedJobId(null);
    void loadUser(false);
  }, [loadUser]);

  useEffect(() => {
    if (!selectedChatId) {
      setChatDetail(null);
      setChatError(null);
      setChatLoading(false);
      return;
    }

    const cached = chatCacheRef.current.get(selectedChatId);
    if (cached) {
      setChatDetail(cached);
      setChatError(null);
      setChatLoading(false);
      return;
    }

    let cancelled = false;
    setChatLoading(true);
    setChatError(null);

    void fetchAdminUserConversation(userId, selectedChatId)
      .then((res) => {
        if (cancelled) return;
        chatCacheRef.current.set(selectedChatId, res.conversation);
        setChatDetail(res.conversation);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof AdminAuthError) {
          onAuthError({ status: err.status, message: err.message });
          return;
        }
        setChatError(err instanceof Error ? err.message : "Failed to load chat messages.");
      })
      .finally(() => {
        if (!cancelled) setChatLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, selectedChatId, onAuthError]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) ?? null,
    [jobs, selectedJobId],
  );

  const jobStats = useMemo(() => {
    let completed = 0;
    let failed = 0;
    let active = 0;
    for (const j of jobs) {
      if (j.status === "completed") completed += 1;
      else if (j.status === "failed") failed += 1;
      else active += 1;
    }
    return { completed, failed, active };
  }, [jobs]);

  const archivedCount = useMemo(
    () => conversations.filter((c) => Boolean(c.archivedAt)).length,
    [conversations],
  );

  const handleJumpToJob = (jobId: string) => {
    setSelectedJobId(jobId);
    setTab("videos");
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Admin
            </button>
            <div className="flex min-w-0 items-center gap-2">
              <Shield className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
              <h1 className="truncate text-base font-bold sm:text-lg">
                {user?.email || (user?.isAnonymous ? "Guest User" : "User Details")}
              </h1>
            </div>
            {adminEmail && (
              <span className="hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600 md:inline-block dark:bg-slate-800 dark:text-slate-300">
                {adminEmail}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadUser(true)}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 px-4 sm:px-6">
          {(
            [
              { id: "chats", label: `Chats (${conversations.length})`, icon: MessageSquare },
              { id: "videos", label: `Videos (${jobs.length})`, icon: Film },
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

        {loading && !user ? (
          <div className="flex items-center justify-center gap-3 py-20 text-slate-500 dark:text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span className="text-sm">Loading user profile, chats, and videos...</span>
          </div>
        ) : user ? (
          <>
            {/* User Summary Cards */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
                <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <User className="h-3.5 w-3.5" />
                  Account
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="truncate font-mono text-sm font-semibold text-slate-900 dark:text-white">
                    {user.email || (user.isAnonymous ? "Guest (Anonymous)" : "No email")}
                  </span>
                  {user.email && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(user.email!, "email")}
                      title="Copy email"
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      {copiedKey === "email" ? (
                        <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="truncate" title={user.id}>
                    {user.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(user.id, "uid")}
                    title="Copy user ID"
                    className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    {copiedKey === "uid" ? (
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>
                <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Signed up {formatDateTime(user.createdAt)} · Last sign-in{" "}
                  {formatRelativeTime(user.lastSignInAt)}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Wallet Balance
                </div>
                <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                  {formatUsd(user.balanceCents)}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Card: {formatUsd(user.paidBalanceCents)} · Promo:{" "}
                  {formatUsd(user.promoBalanceCents)}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Chats
                </div>
                <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                  {conversations.length}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {archivedCount > 0
                    ? `${conversations.length - archivedCount} active · ${archivedCount} archived`
                    : conversations.length > 0
                      ? `Last active ${formatRelativeTime(conversations[0]?.updatedAt)}`
                      : "No conversations yet"}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Videos
                </div>
                <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                  {jobs.length}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {jobStats.completed} completed · {jobStats.active} active · {jobStats.failed}{" "}
                  failed
                </div>
              </div>
            </section>

            {/* TAB: CHATS */}
            {tab === "chats" && (
              <section className="grid gap-4 lg:grid-cols-12">
                {/* Chat List */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-4 lg:max-h-[70vh] dark:border-slate-800 dark:bg-slate-900/70">
                  <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Conversations ({conversations.length})
                  </div>
                  <div className="divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                    {conversations.length === 0 ? (
                      <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                        This user has no Santa chats yet.
                      </div>
                    ) : (
                      conversations.map((c) => {
                        const selected = c.id === selectedChatId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedChatId(c.id)}
                            className={`w-full px-4 py-3 text-left transition-colors ${
                              selected
                                ? "bg-rose-50/80 dark:bg-rose-950/30"
                                : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                {c.pinned && (
                                  <Pin className="h-3 w-3 shrink-0 text-amber-500" />
                                )}
                                <span
                                  className={`truncate text-sm font-medium ${
                                    selected
                                      ? "text-rose-700 dark:text-rose-300"
                                      : "text-slate-900 dark:text-white"
                                  }`}
                                >
                                  {c.title || "Untitled Chat"}
                                </span>
                              </div>
                              <span className="shrink-0 text-[11px] text-slate-400">
                                {formatRelativeTime(c.updatedAt)}
                              </span>
                            </div>
                            {c.preview && (
                              <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                                {c.preview}
                              </p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                              <span className="font-mono">{c.id.slice(0, 8)}</span>
                              {c.archivedAt && (
                                <span className="rounded bg-slate-200 px-1.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  Archived
                                </span>
                              )}
                              {c.metadata?.childName && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {c.metadata.childName}
                                </span>
                              )}
                              {c.metadata?.durationMode && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {c.metadata.durationMode}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Chat Messages Pane */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-8 lg:max-h-[70vh] dark:border-slate-800 dark:bg-slate-900/70">
                  {!selectedChatId ? (
                    <div className="flex flex-1 items-center justify-center p-10 text-xs text-slate-500 dark:text-slate-400">
                      Select a conversation to view its messages.
                    </div>
                  ) : chatLoading ? (
                    <div className="flex flex-1 items-center justify-center gap-2 p-10 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading messages...
                    </div>
                  ) : chatError ? (
                    <div className="m-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{chatError}</span>
                    </div>
                  ) : chatDetail ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {chatDetail.title || "Untitled Chat"}
                            </h2>
                            {chatDetail.archivedAt && (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                Archived
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {chatDetail.messages.length}{" "}
                            {chatDetail.messages.length === 1 ? "message" : "messages"} · Created{" "}
                            {formatDateTime(chatDetail.createdAt)} · Updated{" "}
                            {formatDateTime(chatDetail.updatedAt)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopy(chatDetail.id, `chat-${chatDetail.id}`)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-mono text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {copiedKey === `chat-${chatDetail.id}` ? (
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {chatDetail.id.slice(0, 8)}
                        </button>
                      </div>

                      <div className="flex-1 space-y-4 overflow-y-auto p-5">
                        {chatDetail.messages.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                            This conversation has no messages.
                          </div>
                        ) : (
                          chatDetail.messages.map((msg: ChatMessageItem, idx) => {
                            const isUser = msg.role === "user";
                            const linkedJobId = msg.script?.generatedJobId || msg.job?.id;
                            return (
                              <div
                                key={msg.id || idx}
                                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                              >
                                <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-400">
                                  <span className="font-medium capitalize">
                                    {isUser ? "User" : "Santa Assistant"}
                                  </span>
                                  {msg.createdAt && <span>{formatDateTime(msg.createdAt)}</span>}
                                </div>
                                <div
                                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                                    isUser
                                      ? "bg-rose-600 text-white"
                                      : "border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
                                  }`}
                                >
                                  {msg.text}
                                </div>

                                {msg.script && (
                                  <div className="mt-2 w-full max-w-[85%] rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/20">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
                                        <Sparkles className="h-3.5 w-3.5" />
                                        <span>Script for {msg.script.childName}</span>
                                        <span className="rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-[10px] dark:bg-amber-900/60">
                                          {msg.script.durationMode}
                                        </span>
                                        {msg.script.sceneId && (
                                          <span className="rounded bg-amber-200/50 px-1.5 py-0.5 text-[10px] dark:bg-amber-900/40">
                                            {msg.script.sceneId}
                                          </span>
                                        )}
                                      </div>
                                      {linkedJobId && (
                                        <button
                                          type="button"
                                          onClick={() => handleJumpToJob(linkedJobId)}
                                          className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-amber-950/60"
                                        >
                                          <Film className="h-3 w-3" />
                                          View Video
                                        </button>
                                      )}
                                    </div>
                                    {Array.isArray(msg.script.lines) && msg.script.lines.length > 0 && (
                                      <ol className="mt-2 list-decimal space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                                        {msg.script.lines.map((line, i) => (
                                          <li key={i}>{line}</li>
                                        ))}
                                      </ol>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </>
                  ) : null}
                </div>
              </section>
            )}

            {/* TAB: VIDEOS */}
            {tab === "videos" && (
              <section className="grid gap-4 lg:grid-cols-12">
                {/* Video List */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-4 lg:max-h-[75vh] dark:border-slate-800 dark:bg-slate-900/70">
                  <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Video Jobs ({jobs.length})
                  </div>
                  <div className="divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                    {jobs.length === 0 ? (
                      <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                        This user has no video jobs yet.
                      </div>
                    ) : (
                      jobs.map((job) => {
                        const selected = job.id === selectedJobId;
                        return (
                          <button
                            key={job.id}
                            type="button"
                            onClick={() => setSelectedJobId(job.id)}
                            className={`w-full px-4 py-3 text-left transition-colors ${
                              selected
                                ? "bg-rose-50/80 dark:bg-rose-950/30"
                                : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`truncate text-sm font-semibold ${
                                  selected
                                    ? "text-rose-700 dark:text-rose-300"
                                    : "text-slate-900 dark:text-white"
                                }`}
                              >
                                {job.childName}
                              </span>
                              <JobStatusBadge status={job.status} />
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {job.durationMode}
                              </span>
                              <span>{job.provider}</span>
                              <span>·</span>
                              <span>{formatUsd(job.costCents)}</span>
                              {job.refundedAt && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  Refunded
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                              <span className="font-mono">{job.id.slice(0, 8)}</span>
                              <span>{formatDateTime(job.createdAt)}</span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Video Player & Details Pane */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-8 dark:border-slate-800 dark:bg-slate-900/70">
                  {!selectedJob ? (
                    <div className="flex flex-1 items-center justify-center p-10 text-xs text-slate-500 dark:text-slate-400">
                      Select a video job to preview it and inspect details.
                    </div>
                  ) : (
                    <div className="space-y-5 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                              {selectedJob.childName}
                            </h2>
                            <JobStatusBadge status={selectedJob.status} />
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold dark:bg-slate-800">
                              {selectedJob.durationMode}
                            </span>
                            {selectedJob.payload?.sceneId && (
                              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {selectedJob.payload.sceneId}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Created {formatDateTime(selectedJob.createdAt)} · Stage:{" "}
                            <span className="font-mono">{selectedJob.stage}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(selectedJob.id, `job-${selectedJob.id}`)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            {copiedKey === `job-${selectedJob.id}` ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            {selectedJob.id.slice(0, 8)}
                          </button>
                          {selectedJob.status === "completed" && (
                            <a
                              href={`/video/${encodeURIComponent(selectedJob.id)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
                            >
                              Open Watch Page
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Inline Video Player */}
                      {selectedJob.status === "completed" && selectedJob.videoUrl ? (
                        <div className="overflow-hidden rounded-xl border border-slate-200 bg-black dark:border-slate-800">
                          <video
                            key={selectedJob.id}
                            src={selectedJob.videoUrl}
                            controls
                            playsInline
                            className="mx-auto max-h-[440px] w-full"
                          />
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-950/50">
                          <Film className="h-7 w-7 text-slate-400" />
                          <div className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                            {selectedJob.status === "failed"
                              ? "Video generation failed"
                              : selectedJob.status === "queued"
                                ? "Waiting in queue"
                                : `Rendering (${selectedJob.progress}%)`}
                          </div>
                          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Stage: {selectedJob.stage}
                          </div>
                        </div>
                      )}

                      {selectedJob.errorMessage && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                          <strong>Error:</strong> {selectedJob.errorMessage}
                        </div>
                      )}

                      {/* Script Lines */}
                      {Array.isArray(selectedJob.payload?.lines) &&
                        selectedJob.payload.lines.length > 0 && (
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Santa Script
                            </div>
                            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-sm text-slate-800 dark:text-slate-200">
                              {selectedJob.payload.lines.map((line, i) => (
                                <li key={i}>{line}</li>
                              ))}
                            </ol>
                          </div>
                        )}

                      {/* Job Metadata Grid */}
                      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Provider &amp; Worker
                          </div>
                          <div className="mt-1 font-medium text-slate-900 dark:text-white">
                            {selectedJob.provider}
                          </div>
                          {selectedJob.lockedBy && (
                            <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">
                              {selectedJob.lockedBy}
                            </div>
                          )}
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Timing (Wait / Run / Total)
                          </div>
                          <div className="mt-1 font-mono font-medium text-slate-900 dark:text-white">
                            {formatDuration(selectedJob.waitSec)} /{" "}
                            {formatDuration(selectedJob.runSec)} /{" "}
                            {formatDuration(selectedJob.totalSec)}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Cost &amp; Attempts
                          </div>
                          <div className="mt-1 font-mono font-medium text-slate-900 dark:text-white">
                            {formatUsd(selectedJob.costCents)} · {selectedJob.attempts}/
                            {selectedJob.maxAttempts}
                          </div>
                          {selectedJob.refundedAt && (
                            <div className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                              Refunded {formatRelativeTime(selectedJob.refundedAt)}
                            </div>
                          )}
                        </div>
                        <div className="rounded-lg border border-slate-200 p-3 sm:col-span-3 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Notifications ({selectedJob.notifyEmail})
                          </div>
                          <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            <span>queued: {selectedJob.queuedEmailStatus}</span>
                            <span>ready: {selectedJob.readyEmailStatus}</span>
                            <span>failed: {selectedJob.failedEmailStatus}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
