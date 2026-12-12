import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Clock,
  FileText,
  LifeBuoy,
  Lightbulb,
  Loader2,
  MessageSquareHeart,
  Paperclip,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  fetchSupportTickets,
  getSavedTicketNumbers,
  submitSupportRequest,
  type SupportAttachment,
  type SupportCategory,
  type SupportTicket,
} from "../api/support";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { useUiStore } from "../store/useUiStore";

const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPT_TYPES =
  "image/png,image/jpeg,image/webp,image/gif,.json,.txt,.csv,.md,.log,.pdf";

const CATEGORIES: Array<{
  id: SupportCategory;
  label: string;
  icon: typeof Bug;
}> = [
  { id: "bug", label: "Bug Report", icon: Bug },
  { id: "feature", label: "Feature Request", icon: Lightbulb },
  { id: "feedback", label: "Feedback", icon: MessageSquareHeart },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function SupportModal() {
  const open = useUiStore((s) => s.supportModalOpen);
  const close = useUiStore((s) => s.closeSupportModal);

  const user = useAuthStore((s) => s.user);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const email = useAuthStore((s) => s.email);

  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const serverVersion = useChatStore((s) => s.serverConfig?.version);

  const [tab, setTab] = useState<"new" | "history">("new");
  const [category, setCategory] = useState<SupportCategory>("feedback");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [attachments, setAttachments] = useState<SupportAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<SupportTicket | null>(null);

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadTickets = useCallback(async () => {
    const nums = getSavedTicketNumbers();
    if (nums.length === 0) {
      setTickets([]);
      setTicketsError(null);
      return;
    }
    setTicketsLoading(true);
    setTicketsError(null);
    try {
      const list = await fetchSupportTickets(nums);
      setTickets(list);
    } catch (err) {
      setTicketsError(err instanceof Error ? err.message : "Failed to load your requests");
    } finally {
      setTicketsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  useEffect(() => {
    if (open && tab === "history") {
      void loadTickets();
    }
  }, [open, tab, loadTickets]);

  const addFiles = async (files: FileList | File[]) => {
    setError(null);
    const list = Array.from(files);
    if (list.length === 0) return;

    const remaining = MAX_ATTACHMENTS - attachments.length;
    if (remaining <= 0) {
      setError(`You can attach up to ${MAX_ATTACHMENTS} files per request.`);
      return;
    }

    const next: SupportAttachment[] = [];
    for (const file of list.slice(0, remaining)) {
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" exceeds the 5 MB file size limit.`);
        continue;
      }
      try {
        const base64 = await readFileAsDataUrl(file);
        next.push({
          name: file.name || `screenshot-${Date.now()}.png`,
          type: file.type || "application/octet-stream",
          base64,
          size: file.size,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to read attachment");
      }
    }

    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next].slice(0, MAX_ATTACHMENTS));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const pastedImages: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const file = items[i].getAsFile();
        if (file) {
          pastedImages.push(file);
        }
      }
    }

    if (pastedImages.length > 0) {
      e.preventDefault();
      void addFiles(pastedImages);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedTitle = title.trim();
    const trimmedDesc = description.trim();
    if (!trimmedTitle) {
      setError("Please enter a short summary title.");
      return;
    }
    if (!trimmedDesc) {
      setError("Please describe your feedback or issue.");
      return;
    }

    setSubmitting(true);
    try {
      const ticket = await submitSupportRequest({
        title: trimmedTitle,
        category,
        description: trimmedDesc,
        attachments: attachments.map(({ name, type, base64 }) => ({ name, type, base64 })),
        diagnostics: {
          url: window.location.href,
          appVersion: `v${__APP_VERSION__}`,
          serverVersion: serverVersion ? `v${serverVersion}` : undefined,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          userAgent: window.navigator.userAgent,
          activeConversationId,
        },
        user: {
          id: user?.id ?? null,
          email: email ?? null,
          is_anonymous: isAnonymous,
        },
      });

      setSubmittedTicket(ticket);
      setTitle("");
      setDescription("");
      setAttachments([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit your request");
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Support and Feedback"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/15 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-600/12 text-red-600 dark:bg-red-500/20 dark:text-red-300">
              <LifeBuoy className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Support &amp; Feedback
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Report a bug, request a feature, or share feedback
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={close}
            aria-label="Close support modal"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Two-Tab Bar */}
        <div className="flex border-b border-slate-200 px-5 dark:border-white/10">
          <button
            type="button"
            onClick={() => {
              setTab("new");
              setSubmittedTicket(null);
            }}
            className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
              tab === "new"
                ? "border-red-600 text-red-600 dark:border-amber-400 dark:text-amber-300"
                : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            New Request
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition ${
              tab === "history"
                ? "border-red-600 text-red-600 dark:border-amber-400 dark:text-amber-300"
                : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            My Requests
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === "new" ? (
            submittedTicket ? (
              <div className="space-y-4 py-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Thank you! Request #{submittedTicket.number} received
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    You can check its status anytime under <strong>My Requests</strong>.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedTicket(null);
                      setTab("history");
                    }}
                    className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-500"
                  >
                    View My Requests
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubmittedTicket(null)}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    Submit Another
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                {/* Category selector */}
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Category
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {CATEGORIES.map(({ id, label, icon: Icon }) => {
                      const active = category === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setCategory(id)}
                          className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                            active
                              ? "border-red-500/50 bg-red-50 text-red-700 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-200"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.07]"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label
                    htmlFor="support-title"
                    className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Summary
                  </label>
                  <input
                    id="support-title"
                    type="text"
                    maxLength={150}
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Short summary of your feedback or issue"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
                  />
                </div>

                {/* Description with paste support */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="support-description"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Details
                    </label>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      Tip: Paste screenshots with Ctrl+V
                    </span>
                  </div>
                  <textarea
                    id="support-description"
                    rows={4}
                    maxLength={8000}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    onPaste={handlePaste}
                    placeholder="Tell us what happened, what you expected, or what you'd love to see..."
                    className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400"
                  />
                </div>

                {/* Attachments */}
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Attachments ({attachments.length}/{MAX_ATTACHMENTS})
                    </span>
                    <button
                      type="button"
                      disabled={attachments.length >= MAX_ATTACHMENTS}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-40 dark:text-amber-400 dark:hover:bg-white/10"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                      Add file
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={ACCEPT_TYPES}
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) {
                          void addFiles(e.target.files);
                          e.target.value = "";
                        }
                      }}
                    />
                  </div>

                  {attachments.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {attachments.map((att, idx) => {
                        const isImg = att.type.startsWith("image/");
                        return (
                          <div
                            key={`${att.name}-${idx}`}
                            className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-white/10 dark:bg-slate-950/60"
                          >
                            {isImg ? (
                              <img
                                src={att.base64}
                                alt={att.name}
                                className="h-10 w-10 shrink-0 rounded-lg object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300">
                                <FileText className="h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                                {att.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {formatBytes(att.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label={`Remove ${att.name}`}
                              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    App version &amp; browser info included automatically.
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-rose-500 disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Sending...
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        Submit
                      </>
                    )}
                  </button>
                </div>
              </form>
            )
          ) : (
            /* My Requests Tab */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Requests submitted from this browser
                </p>
                <button
                  type="button"
                  onClick={() => void loadTickets()}
                  disabled={ticketsLoading}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${ticketsLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>

              {ticketsError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
                  <span>{ticketsError}</span>
                </div>
              )}

              {ticketsLoading && tickets.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
                  <span>Loading your requests...</span>
                </div>
              ) : tickets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center dark:border-white/15">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    You haven&apos;t submitted any support requests yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("new")}
                    className="mt-3 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500"
                  >
                    Create a Request
                  </button>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {tickets.map((t) => {
                    const resolved = t.state === "closed";
                    return (
                      <li
                        key={t.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-white/10 dark:bg-white/[0.03]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white">
                              #{t.number} · {t.title}
                            </p>
                            <p className="mt-0.5 text-[11px] capitalize text-slate-500 dark:text-slate-400">
                              {t.category} · {formatDate(t.createdAt)}
                            </p>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              resolved
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {resolved ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                Resolved
                              </>
                            ) : (
                              <>
                                <Clock className="h-3 w-3" />
                                Open
                              </>
                            )}
                          </span>
                        </div>
                        {t.content && (
                          <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-300">
                            {t.content}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
