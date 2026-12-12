import { Send, Sparkles } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useChatStore } from "../store/useChatStore";

const EXAMPLE_PROMPT =
  "Alvin, 5 years old boy, he has been a good boy this year, taking care of his little sister, and he learns to speak chinese";

export function ChatInput() {
  const [text, setText] = useState("");
  const sendMessage = useChatStore((s) => s.sendMessage);
  const isDrafting = useChatStore((s) => s.isDrafting);
  const messagesCount = useChatStore((s) => s.messages.length);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || isDrafting) return;
    const toSend = text;
    setText("");
    await sendMessage(toSend);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <div className="sticky bottom-0 border-t border-white/10 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto max-w-3xl px-4 py-3">
        {messagesCount === 1 && (
          <div className="mb-2.5 flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => void sendMessage(EXAMPLE_PROMPT)}
              disabled={isDrafting}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="truncate">
                Try example: &ldquo;Alvin, 5 years old boy, taking care of his little sister...&rdquo;
              </span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isDrafting}
            placeholder="Tell Santa about the child (name, age, good deeds, hobbies) or ask to tweak the script..."
            className="min-h-[48px] max-h-36 flex-1 resize-none rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-white placeholder-slate-400 focus:border-amber-400/60 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!text.trim() || isDrafting}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-600 text-white shadow-lg shadow-red-900/40 transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="Send message"
          >
            <Send className="h-5 w-5" />
          </button>
        </form>
      </div>
    </div>
  );
}
