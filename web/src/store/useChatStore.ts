import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  fetchServerConfig,
  sendSantaChat,
  startVideoGeneration,
  subscribeToJob,
} from "../api/client";
import type {
  ChatMessageItem,
  DurationMode,
  SantaScriptDraft,
  ServerConfig,
  VideoJob,
} from "../types";

const WELCOME_MESSAGE: ChatMessageItem = {
  id: "welcome",
  role: "assistant",
  text: "Ho, ho, ho! Tell me about the child you'd like Santa to make a personalized Christmas video for — their name, age, and a few wonderful things they've done this year. I'll draft Santa's script first so you can review or tweak it before we film!",
  createdAt: Date.now(),
};

interface ChatState {
  messages: ChatMessageItem[];
  durationMode: DurationMode;
  isDrafting: boolean;
  activeJobId: string | null;
  serverConfig: ServerConfig | null;
  error: string | null;

  loadConfig: () => Promise<void>;
  setDurationMode: (mode: DurationMode) => void;
  sendMessage: (text: string) => Promise<void>;
  updateScriptLines: (messageId: string, lines: string[], childName: string) => void;
  generateVideo: (script: SantaScriptDraft) => Promise<void>;
  clearError: () => void;
  resetChat: () => void;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
  messages: [WELCOME_MESSAGE],
  durationMode: "30s",
  isDrafting: false,
  activeJobId: null,
  serverConfig: null,
  error: null,

  loadConfig: async () => {
    try {
      const cfg = await fetchServerConfig();
      set({ serverConfig: cfg });
    } catch {
      // Backend might not be up yet; ignore silently
    }
  },

  setDurationMode: (mode) => set({ durationMode: mode }),

  clearError: () => set({ error: null }),

  resetChat: () =>
    set({
      messages: [{ ...WELCOME_MESSAGE, createdAt: Date.now() }],
      isDrafting: false,
      activeJobId: null,
      error: null,
    }),

  sendMessage: async (rawText) => {
    const text = rawText.trim();
    if (!text || get().isDrafting) return;

    const userMsg: ChatMessageItem = {
      id: `user-${Date.now()}`,
      role: "user",
      text,
      createdAt: Date.now(),
    };

    const nextMessages = [...get().messages, userMsg];
    set({ messages: nextMessages, isDrafting: true, error: null });

    try {
      // Build compact conversation history for the LLM (excluding welcome & pure video job cards)
      const history = nextMessages
        .filter((m) => m.id !== "welcome" && !m.job)
        .map((m) => {
          if (m.role === "assistant" && m.script) {
            return {
              role: "assistant" as const,
              text: `${m.text}\n[Current draft for ${m.script.childName}: ${JSON.stringify(m.script.lines)}]`,
            };
          }
          return { role: m.role, text: m.text };
        });

      const result = await sendSantaChat(history, get().durationMode);

      const assistantMsg: ChatMessageItem = {
        id: `asst-${Date.now()}`,
        role: "assistant",
        text: result.reply,
        script: result.script,
        createdAt: Date.now(),
      };

      set((state) => ({
        messages: [...state.messages, assistantMsg],
        isDrafting: false,
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      set({ isDrafting: false, error: message });
    }
  },

  updateScriptLines: (messageId, lines, childName) => {
    set((state) => ({
      messages: state.messages.map((m) =>
        m.id === messageId && m.script
          ? { ...m, script: { ...m.script, childName, lines } }
          : m,
      ),
    }));
  },

  generateVideo: async (script) => {
    if (get().activeJobId) return;
    set({ error: null });

    try {
      const job = await startVideoGeneration({
        ...script,
        durationMode: get().durationMode,
      });

      const jobMsgId = `job-${job.id}`;
      const jobMsg: ChatMessageItem = {
        id: jobMsgId,
        role: "assistant",
        text: `Filming Santa's personalized ${job.durationMode} video for ${job.childName}...`,
        job,
        createdAt: Date.now(),
      };

      set((state) => ({
        activeJobId: job.id,
        messages: [...state.messages, jobMsg],
      }));

      subscribeToJob(job.id, (updatedJob: VideoJob) => {
        set((state) => {
          const isFinished =
            updatedJob.status === "completed" || updatedJob.status === "failed";
          return {
            activeJobId: isFinished && state.activeJobId === job.id ? null : state.activeJobId,
            messages: state.messages.map((m) =>
              m.id === jobMsgId
                ? {
                    ...m,
                    text:
                      updatedJob.status === "completed"
                        ? `Ho, ho, ho! Santa's video for ${updatedJob.childName} is ready!`
                        : updatedJob.status === "failed"
                          ? `Sorry, Santa's camera hit a snag while filming for ${updatedJob.childName}.`
                          : m.text,
                    job: updatedJob,
                  }
                : m,
            ),
          };
        });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to start video generation";
      set({ error: message, activeJobId: null });
    }
  },
    }),
    {
      name: "santa-chat-draft-v1",
      partialize: (state) => ({
        messages: state.messages,
        durationMode: state.durationMode,
      }),
    },
  ),
);
