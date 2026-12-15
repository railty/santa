import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Film,
  Hash,
  Loader2,
  LogIn,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { getConversation } from "../api/conversations";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { useUiStore } from "../store/useUiStore";
import { useVideosStore } from "../store/useVideosStore";
import type { ChatMessageItem } from "../types";

function formatShortDate(isoOrMs: string | number): string {
  try {
    const date = new Date(isoOrMs);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);

    if (diffDays === 0) {
      return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    }
    if (diffDays === 1) {
      return "Yesterday";
    }
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

async function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

function formatConversationContent(
  title: string,
  id: string,
  msgs: ChatMessageItem[],
): string {
  const lines: string[] = [`# ${title}`, `Chat ID: ${id}`, ""];
  for (const m of msgs) {
    if (m.id === "welcome" && msgs.length > 1) continue;
    const speaker = m.role === "user" ? "You" : "Santa";
    lines.push(`${speaker}: ${m.text}`);
    if (m.script) {
      lines.push(`  [Script for ${m.script.childName} (${m.script.durationMode})]`);
      m.script.lines.forEach((line, i) => {
        lines.push(`  ${i + 1}. ${line}`);
      });
    }
    if (m.job) {
      const urlPart = m.job.videoUrl ? ` — ${m.job.videoUrl}` : "";
      lines.push(`  [Video Job ${m.job.id}: ${m.job.status}${urlPart}]`);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

function SidebarContent({ onItemSelect }: { onItemSelect?: () => void }) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null);
  const [copiedContentKey, setCopiedContentKey] = useState<string | null>(null);
  const [copyingContentId, setCopyingContentId] = useState<string | null>(null);

  const activeSection = useUiStore((s) => s.activeSection);
  const setActiveSection = useUiStore((s) => s.setActiveSection);
  const selectedVideoId = useUiStore((s) => s.selectedVideoId);
  const selectVideo = useUiStore((s) => s.selectVideo);

  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const conversations = useChatStore((s) => s.conversations);
  const conversationsLoading = useChatStore((s) => s.conversationsLoading);
  const conversationsError = useChatStore((s) => s.conversationsError);
  const loadingConversationId = useChatStore((s) => s.loadingConversationId);
  const loadConversations = useChatStore((s) => s.loadConversations);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const deleteConversationById = useChatStore((s) => s.deleteConversationById);
  const messages = useChatStore((s) => s.messages);
  const isDrafting = useChatStore((s) => s.isDrafting);
  const isStartingJob = useChatStore((s) => s.isStartingJob);
  const resetChat = useChatStore((s) => s.resetChat);

  const authEnabled = useAuthStore((s) => s.enabled);
  const authInitialized = useAuthStore((s) => s.initialized);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);

  const jobs = useVideosStore((s) => s.jobs);
  const loading = useVideosStore((s) => s.loading);
  const error = useVideosStore((s) => s.error);
  const loadJobs = useVideosStore((s) => s.loadJobs);

  const handleCopyChatId = async (id: string) => {
    try {
      await copyToClipboard(id);
      setCopiedIdKey(id);
      window.setTimeout(() => {
        setCopiedIdKey((curr) => (curr === id ? null : curr));
      }, 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyChatContent = async (id: string, title: string) => {
    if (copyingContentId) return;
    setCopyingContentId(id);
    try {
      let chatMessages: ChatMessageItem[];
      if (id === activeConversationId) {
        chatMessages = messages;
      } else {
        const record = await getConversation(id);
        chatMessages = record?.messages ?? [];
      }
      const formatted = formatConversationContent(title, id, chatMessages);
      await copyToClipboard(formatted);
      setCopiedContentKey(id);
      window.setTimeout(() => {
        setCopiedContentKey((curr) => (curr === id ? null : curr));
      }, 1500);
    } catch {
      // ignore fetch/clipboard errors
    } finally {
      setCopyingContentId((curr) => (curr === id ? null : curr));
    }
  };

  if (activeSection === "chats") {
    const isBusy = Boolean(isStartingJob || isDrafting);
    const activeIsSaved = conversations.some((c) => c.id === activeConversationId);
    const hasActiveUserMsg = messages.some((m) => m.role === "user");
    const firstUserMsg = messages.find((m) => m.role === "user");
    const draftTitle = firstUserMsg ? firstUserMsg.text : "New Santa Conversation";
    const lastTimestamp = messages[messages.length - 1]?.createdAt ?? Date.now();

    return (
      <div className="flex h-full flex-col">
        <div className="grid grid-cols-2 gap-2 p-3">
          <button
            type="button"
            disabled={isBusy}
            title="Start a new 15-second Santa video chat"
            onClick={() => {
              setConfirmDeleteId(null);
              resetChat("15s");
              onItemSelect?.();
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-2.5 py-2.5 text-xs font-semibold text-white shadow-md shadow-red-900/20 transition hover:from-red-500 hover:to-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">15s Video</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            title="Start a new 30-second Santa video chat"
            onClick={() => {
              setConfirmDeleteId(null);
              resetChat("30s");
              onItemSelect?.();
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-red-600/30 bg-red-600/10 px-2.5 py-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-600/15 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-400/30 dark:bg-red-500/15 dark:text-red-200 dark:hover:bg-red-500/25"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">30s Video</span>
          </button>
        </div>

        <div className="flex items-center justify-between px-3 pb-1.5 pt-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Conversations
          </span>
          {authEnabled && (
            <button
              type="button"
              onClick={() => void loadConversations()}
              disabled={conversationsLoading}
              title="Refresh conversations"
              aria-label="Refresh conversations"
              className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${conversationsLoading ? "animate-spin" : ""}`}
              />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3">
          {/* Show current unsaved draft at the top when starting a new conversation */}
          {!activeIsSaved && (
            <button
              type="button"
              onClick={() => onItemSelect?.()}
              className="mb-1.5 flex w-full items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-50/70 px-3 py-2.5 text-left shadow-xs transition dark:border-amber-400/35 dark:bg-white/[0.08]"
            >
              <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-amber-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                  {draftTitle}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {hasActiveUserMsg ? "Saving…" : "New draft"} · {formatShortDate(lastTimestamp)}
                </p>
              </div>
            </button>
          )}

          {conversationsError && (
            <div className="mb-2 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-50 p-2.5 text-[11px] text-red-700 dark:bg-red-950/50 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500 dark:text-red-400" />
              <span>{conversationsError}</span>
            </div>
          )}

          {conversationsLoading && conversations.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-500 dark:text-amber-400" />
              <span>Loading chats...</span>
            </div>
          ) : conversations.length === 0 ? (
            <p className="mt-3 px-2 text-center text-[11px] text-slate-400 dark:text-slate-500">
              Your Santa conversations will be saved here automatically.
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                const isLoadingItem = loadingConversationId === conv.id;
                const isConfirmingDelete = confirmDeleteId === conv.id;
                const isCopiedId = copiedIdKey === conv.id;
                const isCopiedContent = copiedContentKey === conv.id;
                const isCopyingContent = copyingContentId === conv.id;

                return (
                  <li key={conv.id} className="group relative">
                    <div
                      className={`flex items-center gap-1.5 rounded-xl border px-3 py-2.5 transition ${
                        isActive
                          ? "border-red-500/40 bg-red-50/80 shadow-xs dark:border-amber-400/40 dark:bg-white/[0.09]"
                          : "border-transparent bg-transparent hover:border-slate-200 hover:bg-white/80 dark:hover:border-white/10 dark:hover:bg-white/[0.04]"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isBusy || isLoadingItem}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void selectConversation(conv.id).then(() => onItemSelect?.());
                        }}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isLoadingItem ? (
                          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-amber-500 dark:text-amber-400" />
                        ) : (
                          <MessageSquare
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              isActive
                                ? "text-red-500 dark:text-amber-400"
                                : "text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300"
                            }`}
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                            {conv.title}
                          </p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="truncate">{formatShortDate(conv.updatedAt)}</span>
                            {conv.metadata?.durationMode && (
                              <>
                                <span>·</span>
                                <span>{conv.metadata.durationMode}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      {/* 3 inline icon buttons: Copy content, Copy chat ID (#), Delete */}
                      {isConfirmingDelete ? (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void deleteConversationById(conv.id);
                            }}
                            title="Confirm delete"
                            aria-label="Confirm delete conversation"
                            className="rounded-md bg-red-600 p-1 text-white transition hover:bg-red-500"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            title="Cancel"
                            aria-label="Cancel delete"
                            className="rounded-md p-1 text-slate-500 transition hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-white/10"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`flex shrink-0 items-center gap-0.5 transition ${
                            isCopiedId || isCopiedContent || isCopyingContent
                              ? "opacity-100"
                              : "opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                          }`}
                        >
                          <button
                            type="button"
                            disabled={isCopyingContent}
                            onClick={() => void handleCopyChatContent(conv.id, conv.title)}
                            title={
                              isCopiedContent ? "Copied chat content!" : "Copy chat content"
                            }
                            aria-label={`Copy chat content for ${conv.title}`}
                            className={`rounded-md p-1 transition disabled:opacity-50 ${
                              isCopiedContent
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-slate-400 hover:bg-slate-200/80 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-slate-200"
                            }`}
                          >
                            {isCopyingContent ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isCopiedContent ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleCopyChatId(conv.id)}
                            title={isCopiedId ? "Copied chat ID!" : "Copy chat ID"}
                            aria-label={`Copy chat ID for ${conv.title}`}
                            className={`rounded-md p-1 transition ${
                              isCopiedId
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-slate-400 hover:bg-slate-200/80 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-slate-200"
                            }`}
                          >
                            {isCopiedId ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Hash className="h-3.5 w-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(conv.id)}
                            title="Delete conversation"
                            aria-label={`Delete ${conv.title}`}
                            className="rounded-md p-1 text-slate-400 transition hover:bg-red-500/10 hover:text-red-600 disabled:pointer-events-none disabled:opacity-40 dark:text-slate-500 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    );
  }

  // Videos sidebar
  const needsSignIn = authEnabled && authInitialized && isAnonymous;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200/80 px-3.5 py-3 dark:border-white/10">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-red-600 dark:text-amber-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            My Videos
          </span>
        </div>
        {!needsSignIn && (
          <button
            type="button"
            onClick={() => void loadJobs()}
            disabled={loading}
            title="Refresh videos"
            aria-label="Refresh videos"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5">
        {needsSignIn ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-center dark:border-white/10 dark:bg-white/[0.04]">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Sign in to see all your generated Santa videos across sessions.
            </p>
            <button
              type="button"
              onClick={() => openUpgradeModal(null)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in
            </button>
          </div>
        ) : loading && jobs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-amber-500 dark:text-amber-400" />
            <span>Loading videos...</span>
          </div>
        ) : error ? (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
            <span>{error}</span>
          </div>
        ) : jobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center dark:border-white/15">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No Santa videos yet.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveSection("chats");
                onItemSelect?.();
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Create a video
            </button>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {jobs.map((job) => {
              const isSelected = job.id === selectedVideoId;
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    onClick={() => {
                      selectVideo(job.id);
                      onItemSelect?.();
                    }}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                      isSelected
                        ? "border-red-500/40 bg-red-50/80 shadow-xs dark:border-amber-400/40 dark:bg-white/[0.09]"
                        : "border-transparent bg-transparent hover:border-slate-200 hover:bg-white/80 dark:hover:border-white/10 dark:hover:bg-white/[0.04]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                        {job.childName}
                      </span>
                      {job.status === "completed" ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Ready
                        </span>
                      ) : job.status === "failed" ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-medium text-red-700 dark:text-red-300">
                          <AlertCircle className="h-3 w-3" />
                          Failed
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                          <Clock className="h-3 w-3" />
                          {job.status === "queued" ? "Queued" : `${job.progress}%`}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{formatShortDate(job.createdAt)}</span>
                      <span>·</span>
                      <span>{job.durationMode}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Sidebar() {
  const activeSection = useUiStore((s) => s.activeSection);
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const mobileDrawerOpen = useUiStore((s) => s.mobileDrawerOpen);
  const setMobileDrawerOpen = useUiStore((s) => s.setMobileDrawerOpen);

  if (activeSection === "settings") {
    return null;
  }

  return (
    <>
      {/* Desktop collapsible sidebar */}
      {sidebarOpen && (
        <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-slate-50/70 md:flex md:flex-col dark:border-white/10 dark:bg-slate-950/60">
          <SidebarContent />
        </aside>
      )}

      {/* Mobile slide-over drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col border-r border-slate-200 bg-slate-50 shadow-2xl dark:border-white/10 dark:bg-slate-900">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-3.5 dark:border-white/10">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                Workshop Menu
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close menu"
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <SidebarContent onItemSelect={() => setMobileDrawerOpen(false)} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
