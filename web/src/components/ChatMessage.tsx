import { Undo2 } from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import type { ChatMessageItem } from "../types";
import { JobCard } from "./JobCard";
import { ScriptCard } from "./ScriptCard";

interface ChatMessageProps {
  message: ChatMessageItem;
  isLast: boolean;
}

export function ChatMessage({ message, isLast }: ChatMessageProps) {
  const undoToMessage = useChatStore((s) => s.undoToMessage);
  const isDrafting = useChatStore((s) => s.isDrafting);
  const activeJobId = useChatStore((s) => s.activeJobId);

  const isUser = message.role === "user";
  const isBusy = Boolean(isDrafting || activeJobId);
  // User messages can always be undone (rewinds to before that prompt).
  // Assistant messages can be undone whenever there are messages after them.
  const showUndo = isUser || !isLast;

  const undoButton = showUndo ? (
    <button
      type="button"
      disabled={isBusy}
      onClick={() => undoToMessage(message.id)}
      title="Undo to this point"
      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-40 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-slate-200"
    >
      <Undo2 className="h-3.5 w-3.5" />
      <span>Undo to this point</span>
    </button>
  ) : null;

  if (isUser) {
    return (
      <div className="group flex flex-col items-end gap-1">
        <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-gradient-to-br from-red-600 to-rose-700 px-4 py-3 text-sm leading-relaxed text-white shadow-md shadow-red-950/20">
          {message.text}
        </div>
        {undoButton}
      </div>
    );
  }

  return (
    <div className="group flex items-start gap-3">
      <div className="relative mt-0.5 h-8 w-8 shrink-0 overflow-hidden rounded-full border border-amber-500/40 bg-red-950 dark:border-amber-400/30">
        <img
          src="/api/santa-avatar"
          alt="Santa"
          className="h-full w-full object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = "none";
          }}
        />
        <span className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center text-sm">
          🎅
        </span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <div className="w-full rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-2xs dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-100 dark:shadow-none dark:backdrop-blur-sm">
          <p className="whitespace-pre-wrap">{message.text}</p>
          {message.script && <ScriptCard messageId={message.id} script={message.script} />}
          {message.job && <JobCard job={message.job} />}
        </div>
        {undoButton}
      </div>
    </div>
  );
}
