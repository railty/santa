import { Send } from "lucide-react";
import { useEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import { useChatStore } from "../store/useChatStore";

export function ChatInput() {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const text = useChatStore((s) => s.draftInput);
  const focusNonce = useChatStore((s) => s.draftInputFocusNonce);
  const setDraftInput = useChatStore((s) => s.setDraftInput);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const isDrafting = useChatStore((s) => s.isDrafting);

  useEffect(() => {
    if (focusNonce === 0) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, [focusNonce]);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || isDrafting) return;
    const toSend = text;
    setDraftInput("");
    await sendMessage(toSend);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <div className="shrink-0 border-t border-slate-200 bg-white/90 backdrop-blur-md dark:border-white/10 dark:bg-slate-950/90">
      <div className="mx-auto max-w-3xl px-4 py-3">
        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            onChange={(e) => setDraftInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isDrafting}
            placeholder="Tell Santa about the child (name, age, good deeds, hobbies) or ask to tweak the script..."
            className="min-h-[48px] max-h-36 flex-1 resize-none rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder-slate-400 focus:border-red-500 focus:bg-white focus:outline-none disabled:opacity-50 dark:border-white/15 dark:bg-white/[0.06] dark:text-white dark:placeholder-slate-400 dark:focus:border-amber-400/60 dark:focus:bg-white/[0.08]"
          />
          <button
            type="submit"
            disabled={!text.trim() || isDrafting}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-600 text-white shadow-lg shadow-red-900/25 transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="Send message"
          >
            <Send className="h-5 w-5" />
          </button>
        </form>
      </div>
    </div>
  );
}
