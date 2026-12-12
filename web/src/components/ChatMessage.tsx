import type { ChatMessageItem } from "../types";
import { JobCard } from "./JobCard";
import { ScriptCard } from "./ScriptCard";

interface ChatMessageProps {
  message: ChatMessageItem;
}

export function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-gradient-to-br from-red-600 to-rose-700 px-4 py-3 text-sm leading-relaxed text-white shadow-md shadow-red-950/30">
          {message.text}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div className="relative mt-0.5 h-8 w-8 shrink-0 overflow-hidden rounded-full border border-amber-400/30 bg-red-950">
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

      <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-white/10 bg-white/[0.06] px-4 py-3 text-sm leading-relaxed text-slate-100 backdrop-blur-sm">
        <p className="whitespace-pre-wrap">{message.text}</p>
        {message.script && <ScriptCard messageId={message.id} script={message.script} />}
        {message.job && <JobCard job={message.job} />}
      </div>
    </div>
  );
}
