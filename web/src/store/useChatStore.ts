import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  fetchServerConfig,
  InsufficientCreditsError,
  sendSantaChat,
  startVideoGeneration,
  subscribeToJob,
} from "../api/client";
import {
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  upsertConversation,
} from "../api/conversations";
import { trackVideoGenerated, trackViewContent } from "../lib/analytics";
import { buildChatPath, CHATS_BASE_PATH, navigateTo } from "../lib/router";
import { isValidSceneSelection } from "../lib/scenes";
import type {
  ChatMessageItem,
  ConversationSummary,
  DurationMode,
  SantaSceneSelection,
  SantaScriptDraft,
  ServerConfig,
  VideoJob,
} from "../types";
import { useCreditsStore } from "./useCreditsStore";
import { useUiStore, type RouteSyncOptions } from "./useUiStore";
import { useVideosStore } from "./useVideosStore";

const WELCOME_MESSAGE: ChatMessageItem = {
  id: "welcome",
  role: "assistant",
  text: "Ho, ho, ho! Tell me about the child you'd like Santa to make a personalized Christmas video for — their name, age, and a few wonderful things they've done this year. I'll draft Santa's script first so you can review or tweak it before we film!",
  createdAt: Date.now(),
};

function createFreshWelcome(): ChatMessageItem {
  return { ...WELCOME_MESSAGE, createdAt: Date.now() };
}

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // RFC4122 v4 fallback for older environments
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isUuid(value: string | null | undefined): value is string {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function truncateText(text: string, maxLen: number): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1).trimEnd()}…`;
}

function hasUserMessages(messages: ChatMessageItem[]): boolean {
  return messages.some((m) => m.role === "user");
}

function readLegacyV1Draft(): { messages: ChatMessageItem[]; durationMode?: DurationMode } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("santa-chat-draft-v1");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      state?: { messages?: ChatMessageItem[]; durationMode?: DurationMode };
    };
    const msgs = parsed?.state?.messages;
    if (Array.isArray(msgs) && hasUserMessages(msgs)) {
      return { messages: msgs, durationMode: parsed.state?.durationMode };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function extractLatestChildName(messages: ChatMessageItem[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const childName = messages[i].script?.childName || messages[i].job?.childName;
    if (childName && childName.trim()) {
      return childName.trim();
    }
  }
  return undefined;
}

function deriveConversationTitle(
  messages: ChatMessageItem[],
  customTitle?: string,
): string {
  if (customTitle && customTitle.trim()) {
    return customTitle.trim();
  }

  const childName = extractLatestChildName(messages);
  if (childName) {
    return `Santa for ${childName}`;
  }

  const firstUser = messages.find((m) => m.role === "user");
  if (firstUser?.text) {
    return truncateText(firstUser.text, 56);
  }
  return "New Santa Conversation";
}

function deriveConversationPreview(messages: ChatMessageItem[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.id === "welcome") continue;
    if (m.text?.trim()) {
      return truncateText(m.text, 100);
    }
  }
  return null;
}

function upsertSummaryInList(
  list: ConversationSummary[],
  summary: ConversationSummary,
): ConversationSummary[] {
  const filtered = list.filter((c) => c.id !== summary.id);
  const next = [summary, ...filtered];
  next.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
  return next;
}

interface ChatState {
  activeConversationId: string;
  ownerUserId: string | null;
  ownerIsAnonymous: boolean;
  conversations: ConversationSummary[];
  conversationsLoading: boolean;
  conversationsLoaded: boolean;
  conversationsError: string | null;
  loadingConversationId: string | null;

  messages: ChatMessageItem[];
  draftInput: string;
  draftInputFocusNonce: number;
  durationMode: DurationMode;
  selectedScene: SantaSceneSelection;
  isDrafting: boolean;
  isStartingJob: boolean;
  activeJobId: string | null;
  serverConfig: ServerConfig | null;
  error: string | null;

  loadConfig: () => Promise<void>;
  syncForUser: (userId: string | null, isAnonymous?: boolean) => Promise<void>;
  loadConversations: () => Promise<void>;
  selectConversation: (id: string, options?: RouteSyncOptions) => Promise<boolean>;
  deleteConversationById: (id: string) => Promise<void>;
  renameConversationById: (id: string, title: string) => Promise<void>;

  setDurationMode: (mode: DurationMode) => void;
  setSelectedScene: (scene: SantaSceneSelection) => void;
  setDraftInput: (text: string, focus?: boolean) => void;
  sendMessage: (text: string, sceneOverride?: SantaSceneSelection) => Promise<void>;
  updateScriptLines: (messageId: string, lines: string[], childName: string) => void;
  updateScriptScene: (messageId: string, sceneId: SantaSceneSelection) => void;
  undoToMessage: (messageId: string) => void;
  generateVideo: (script: SantaScriptDraft) => Promise<void>;
  clearError: () => void;
  resetChat: (mode?: DurationMode, options?: RouteSyncOptions) => void;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => {
      const persistActiveConversation = async (override?: {
        id?: string;
        messages?: ChatMessageItem[];
        durationMode?: DurationMode;
        allowEmpty?: boolean;
      }) => {
        const state = get();
        const convId = isUuid(override?.id ?? state.activeConversationId)
          ? (override?.id ?? state.activeConversationId)
          : generateUuid();
        const msgs = override?.messages ?? state.messages;
        const durationMode = override?.durationMode ?? state.durationMode;
        const selectedScene = state.selectedScene;

        if (!override?.allowEmpty && !hasUserMessages(msgs)) return;

        if (convId !== state.activeConversationId) {
          set({ activeConversationId: convId });
        }

        const existing = state.conversations.find((c) => c.id === convId);
        const childName = extractLatestChildName(msgs);
        const customTitle = existing?.metadata?.customTitle === true ? existing.title : undefined;
        const title = customTitle ?? deriveConversationTitle(msgs);
        const preview = deriveConversationPreview(msgs);

        try {
          const saved = await upsertConversation({
            id: convId,
            title,
            preview,
            messages: msgs,
            metadata: {
              ...(existing?.metadata ?? {}),
              durationMode,
              sceneId: selectedScene,
              ...(childName ? { childName } : {}),
            },
          });

          if (saved) {
            set((s) => ({
              conversations: upsertSummaryInList(s.conversations, saved),
              conversationsError: null,
            }));
          }
        } catch (err) {
          console.error("Failed to save conversation:", err);
          set({
            conversationsError:
              err instanceof Error ? err.message : "Failed to save conversation",
          });
        }
      };

      return {
        activeConversationId: generateUuid(),
        ownerUserId: null,
        ownerIsAnonymous: true,
        conversations: [],
        conversationsLoading: false,
        conversationsLoaded: false,
        conversationsError: null,
        loadingConversationId: null,

        messages: [WELCOME_MESSAGE],
        draftInput: "",
        draftInputFocusNonce: 0,
        durationMode: useUiStore.getState().defaultDurationMode,
        selectedScene: "random",
        isDrafting: false,
        isStartingJob: false,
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

        syncForUser: async (userId, isAnonymous = false) => {
          if (!userId) {
            set({
              conversations: [],
              conversationsLoaded: false,
              conversationsLoading: false,
              conversationsError: null,
            });
            return;
          }

          const prevOwner = get().ownerUserId;
          const prevWasAnonymous = get().ownerIsAnonymous;
          const switchedAccount = Boolean(prevOwner && prevOwner !== userId);
          const promotedGuestChat =
            switchedAccount &&
            prevWasAnonymous &&
            !isAnonymous &&
            hasUserMessages(get().messages);

          if (promotedGuestChat) {
            // Guest with an active chat just signed into an existing verified account.
            // Keep their conversation intact and clone it under a fresh ID so RLS allows
            // saving it to the signed-in account.
            const promotedId = generateUuid();
            set({
              ownerUserId: userId,
              ownerIsAnonymous: false,
              activeConversationId: promotedId,
              isDrafting: false,
              activeJobId: null,
              error: null,
              conversations: [],
              conversationsLoaded: false,
            });
            if (useUiStore.getState().activeSection === "chats") {
              navigateTo(buildChatPath(promotedId), { replace: true });
            }
          } else if (switchedAccount) {
            // Account changed (e.g. sign-out or signing into a different existing account).
            // Clear the previous account's active chat so it never bleeds into the new user.
            set({
              ownerUserId: userId,
              ownerIsAnonymous: isAnonymous,
              activeConversationId: generateUuid(),
              messages: [createFreshWelcome()],
              durationMode: useUiStore.getState().defaultDurationMode,
              isDrafting: false,
              activeJobId: null,
              error: null,
              conversations: [],
              conversationsLoaded: false,
            });
            if (useUiStore.getState().activeSection === "chats") {
              navigateTo(CHATS_BASE_PATH, { replace: true });
            }
          } else if (prevOwner !== userId || prevWasAnonymous !== isAnonymous) {
            set({ ownerUserId: userId, ownerIsAnonymous: isAnonymous });
          }

          await get().loadConversations();

          // Migrate legacy single-chat localStorage draft (santa-chat-draft-v1) if present
          // and current chat is still empty, then clear the old key so it only runs once.
          if (!switchedAccount && !hasUserMessages(get().messages)) {
            const legacy = readLegacyV1Draft();
            if (legacy) {
              set({
                messages: legacy.messages,
                ...(legacy.durationMode ? { durationMode: legacy.durationMode } : {}),
              });
              try {
                window.localStorage.removeItem("santa-chat-draft-v1");
              } catch {
                // ignore
              }
            }
          }

          // If the same user has an unsaved local chat, or a guest chat was just promoted
          // into this signed-in account, persist it to Supabase so it appears in the sidebar.
          const currentState = get();
          if (
            (!switchedAccount || promotedGuestChat) &&
            hasUserMessages(currentState.messages) &&
            !currentState.conversations.some((c) => c.id === currentState.activeConversationId)
          ) {
            await persistActiveConversation();
          }
        },

        loadConversations: async () => {
          set({ conversationsLoading: true, conversationsError: null });
          try {
            const items = await listConversations();
            set({
              conversations: items,
              conversationsLoading: false,
              conversationsLoaded: true,
              conversationsError: null,
            });
          } catch (err) {
            set({
              conversationsLoading: false,
              conversationsLoaded: true,
              conversationsError:
                err instanceof Error ? err.message : "Failed to load chat history",
            });
          }
        },

        selectConversation: async (id, options) => {
          const state = get();
          if (state.isStartingJob || state.isDrafting) return false;
          if (id === state.activeConversationId && hasUserMessages(state.messages)) {
            if (options?.syncUrl !== false && useUiStore.getState().activeSection === "chats") {
              navigateTo(buildChatPath(id), { replace: options?.replace });
            }
            return true;
          }

          set({ loadingConversationId: id, error: null });
          try {
            const record = await getConversation(id);
            if (!record) {
              set({ loadingConversationId: null });
              return false;
            }
            const loadedMessages =
              record.messages.length > 0 ? record.messages : [createFreshWelcome()];
            set({
              activeConversationId: record.id,
              messages: loadedMessages,
              durationMode:
                record.metadata?.durationMode ?? useUiStore.getState().defaultDurationMode,
              selectedScene: isValidSceneSelection(record.metadata?.sceneId)
                ? record.metadata.sceneId
                : "random",
              loadingConversationId: null,
              isDrafting: false,
              activeJobId: null,
              error: null,
            });
            if (options?.syncUrl !== false && useUiStore.getState().activeSection === "chats") {
              navigateTo(buildChatPath(record.id), { replace: options?.replace });
            }
            return true;
          } catch (err) {
            set({
              loadingConversationId: null,
              error: err instanceof Error ? err.message : "Failed to open conversation",
            });
            return false;
          }
        },

        deleteConversationById: async (id) => {
          const prevList = get().conversations;
          const isDeletingActive = get().activeConversationId === id;

          // Optimistic update
          set((s) => ({
            conversations: s.conversations.filter((c) => c.id !== id),
            ...(isDeletingActive
              ? {
                  activeConversationId: generateUuid(),
                  messages: [createFreshWelcome()],
                  durationMode: useUiStore.getState().defaultDurationMode,
                  selectedScene: "random" as const,
                  isDrafting: false,
                  activeJobId: null,
                  error: null,
                }
              : {}),
          }));
          if (isDeletingActive && useUiStore.getState().activeSection === "chats") {
            navigateTo(CHATS_BASE_PATH, { replace: true });
          }

          try {
            await deleteConversation(id);
          } catch (err) {
            // Roll back list on error
            set({
              conversations: prevList,
              conversationsError:
                err instanceof Error ? err.message : "Failed to delete conversation",
            });
          }
        },

        renameConversationById: async (id, title) => {
          const trimmed = title.trim();
          if (!trimmed) return;

          set((s) => ({
            conversations: s.conversations.map((c) =>
              c.id === id
                ? { ...c, title: trimmed, metadata: { ...c.metadata, customTitle: true } }
                : c,
            ),
          }));

          try {
            await renameConversation(id, trimmed);
          } catch (err) {
            set({
              conversationsError:
                err instanceof Error ? err.message : "Failed to rename conversation",
            });
          }
        },

        setDurationMode: (mode) => {
          // Only allow changing duration on a fresh chat before any messages are sent
          if (hasUserMessages(get().messages)) return;
          set({ durationMode: mode });
        },

        setSelectedScene: (scene) => {
          set({ selectedScene: scene });
          if (hasUserMessages(get().messages)) {
            void persistActiveConversation();
          }
        },

        setDraftInput: (text, focus = false) => {
          set((state) => ({
            draftInput: text,
            ...(focus ? { draftInputFocusNonce: state.draftInputFocusNonce + 1 } : {}),
          }));
        },

        clearError: () => set({ error: null }),

        resetChat: (mode, options) => {
          set({
            activeConversationId: generateUuid(),
            messages: [createFreshWelcome()],
            draftInput: "",
            durationMode: mode ?? useUiStore.getState().defaultDurationMode,
            selectedScene: "random",
            isDrafting: false,
            activeJobId: null,
            error: null,
          });
          if (options?.syncUrl !== false && useUiStore.getState().activeSection === "chats") {
            navigateTo(CHATS_BASE_PATH, { replace: options?.replace });
          }
        },

        sendMessage: async (rawText, sceneOverride) => {
          const text = rawText.trim();
          if (!text || get().isDrafting) return;

          const convId = isUuid(get().activeConversationId)
            ? get().activeConversationId
            : generateUuid();

          const userMsg: ChatMessageItem = {
            id: `user-${Date.now()}`,
            role: "user",
            text,
            createdAt: Date.now(),
          };

          const nextMessages = [...get().messages, userMsg];
          set({
            activeConversationId: convId,
            messages: nextMessages,
            ...(sceneOverride ? { selectedScene: sceneOverride } : {}),
            isDrafting: true,
            error: null,
          });

          if (useUiStore.getState().activeSection === "chats") {
            navigateTo(buildChatPath(convId), { replace: true });
          }

          // Persist immediately so the conversation appears in the sidebar right away
          void persistActiveConversation({ id: convId, messages: nextMessages });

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

            if (result.script) {
              const duration = result.script.durationMode ?? get().durationMode;
              trackViewContent({
                contentName: `Santa ${duration} Script Draft`,
                contentCategory: duration,
                valueCents: useCreditsStore.getState().getPriceForDuration(duration),
              });
            }

            const assistantMsg: ChatMessageItem = {
              id: `asst-${Date.now()}`,
              role: "assistant",
              text: result.reply,
              script: result.script,
              createdAt: Date.now(),
            };

            const finalMessages = [...get().messages, assistantMsg];
            set({
              messages: finalMessages,
              isDrafting: false,
            });

            void persistActiveConversation({ id: convId, messages: finalMessages });
          } catch (err) {
            const message = err instanceof Error ? err.message : "Something went wrong";
            set({ isDrafting: false, error: message });
          }
        },

        updateScriptLines: (messageId, lines, childName) => {
          const nextMessages = get().messages.map((m) =>
            m.id === messageId && m.script
              ? { ...m, script: { ...m.script, childName, lines } }
              : m,
          );
          set({ messages: nextMessages });
          void persistActiveConversation({ messages: nextMessages });
        },

        updateScriptScene: (messageId, sceneId) => {
          const nextMessages = get().messages.map((m) =>
            m.id === messageId && m.script
              ? { ...m, script: { ...m.script, sceneId } }
              : m,
          );
          set({ messages: nextMessages });
          void persistActiveConversation({ messages: nextMessages });
        },

        undoToMessage: (messageId) => {
          const state = get();
          if (state.isDrafting || state.isStartingJob) return;

          const idx = state.messages.findIndex((m) => m.id === messageId);
          if (idx === -1) return;

          const target = state.messages[idx];
          // For user messages, rewind to right before that prompt (undoing that turn & after).
          // For assistant messages, keep that reply and discard everything after it.
          const cutIndex = target.role === "user" ? idx : idx + 1;
          if (cutIndex >= state.messages.length) return;

          const sliced = state.messages.slice(0, cutIndex);
          const nextMessages = sliced.length > 0 ? sliced : [createFreshWelcome()];
          const alreadySaved = state.conversations.some(
            (c) => c.id === state.activeConversationId,
          );

          set((curr) => ({
            messages: nextMessages,
            error: null,
            ...(target.role === "user"
              ? {
                  draftInput: target.text,
                  draftInputFocusNonce: curr.draftInputFocusNonce + 1,
                }
              : {}),
          }));

          if (alreadySaved || hasUserMessages(nextMessages)) {
            void persistActiveConversation({
              messages: nextMessages,
              allowEmpty: alreadySaved,
            });
          }
        },

        generateVideo: async (script) => {
          if (get().isStartingJob) return;
          set({ isStartingJob: true, error: null });

          const convId = get().activeConversationId;

          const effectiveDuration = script.durationMode ?? get().durationMode;
          const chatScene = get().selectedScene;
          const effectiveScene =
            script.sceneId ??
            (chatScene && chatScene !== "random"
              ? chatScene
              : useUiStore.getState().defaultScene);

          try {
            const { job, balanceCents, costCents, deduplicated } = await startVideoGeneration({
              ...script,
              durationMode: effectiveDuration,
              sceneId: effectiveScene,
            });

            if (!deduplicated) {
              trackVideoGenerated({
                jobId: job.id,
                durationMode: job.durationMode,
                sceneId: job.sceneId ?? effectiveScene,
                valueCents:
                  typeof costCents === "number"
                    ? costCents
                    : useCreditsStore.getState().getPriceForDuration(effectiveDuration),
              });
            }

            if (typeof balanceCents === "number") {
              useCreditsStore.getState().setBalanceCents(balanceCents);
            }
            void useCreditsStore.getState().loadCredits();

            const jobMsgId = `job-${job.id}`;
            const jobMsg: ChatMessageItem = {
              id: jobMsgId,
              role: "assistant",
              text: `Santa's ${job.durationMode} video for ${job.childName} is in the workshop queue!`,
              job,
              createdAt: Date.now(),
            };

            useVideosStore.getState().upsertJob(job);

            const currentMessages = get().messages;
            let targetScriptIdx = script.sourceMessageId
              ? currentMessages.findIndex(
                  (m) => m.id === script.sourceMessageId && Boolean(m.script),
                )
              : -1;
            if (targetScriptIdx === -1) {
              for (let i = currentMessages.length - 1; i >= 0; i--) {
                if (currentMessages[i].script) {
                  targetScriptIdx = i;
                  break;
                }
              }
            }

            const updatedWithGeneratedFlag =
              targetScriptIdx >= 0
                ? currentMessages.map((m, idx) =>
                    idx === targetScriptIdx && m.script
                      ? {
                          ...m,
                          script: {
                            ...m.script,
                            sceneId: effectiveScene,
                            generatedJobId: job.id,
                          },
                        }
                      : m,
                  )
                : currentMessages;

            const alreadyHasJobMsg = updatedWithGeneratedFlag.some((m) => m.id === jobMsgId);
            const messagesWithJob = alreadyHasJobMsg
              ? updatedWithGeneratedFlag
              : [...updatedWithGeneratedFlag, jobMsg];
            set({
              isStartingJob: false,
              activeJobId: job.id,
              messages: messagesWithJob,
            });

            void persistActiveConversation({ id: convId, messages: messagesWithJob });

            subscribeToJob(job.id, (updatedJob: VideoJob) => {
              useVideosStore.getState().upsertJob(updatedJob);
              let finishedMessages: ChatMessageItem[] | null = null;

              set((state) => {
                const isFinished =
                  updatedJob.status === "completed" || updatedJob.status === "failed";
                const nextActiveJobId =
                  isFinished && state.activeJobId === job.id ? null : state.activeJobId;

                if (state.activeConversationId !== convId) {
                  return { activeJobId: nextActiveJobId };
                }

                const updatedMessages = state.messages.map((m) =>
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
                );
                if (isFinished) {
                  finishedMessages = updatedMessages;
                }
                return {
                  activeJobId: nextActiveJobId,
                  messages: updatedMessages,
                };
              });

              if (finishedMessages) {
                void persistActiveConversation({ id: convId, messages: finishedMessages });
              }
              if (updatedJob.status === "failed") {
                // Refresh credits so any automatic refund shows immediately
                void useCreditsStore.getState().loadCredits();
              }
            });
          } catch (err) {
            if (err instanceof InsufficientCreditsError) {
              useCreditsStore.getState().setBalanceCents(err.balanceCents);
              useCreditsStore.getState().openCreditsModal({
                neededCents: err.costCents,
                durationMode: effectiveDuration,
                script,
              });
              set({ isStartingJob: false });
              return;
            }
            const message =
              err instanceof Error ? err.message : "Failed to start video generation";
            set({ error: message, isStartingJob: false });
          }
        },
      };
    },
    {
      name: "santa-chat-draft-v2",
      partialize: (state) => ({
        activeConversationId: state.activeConversationId,
        ownerUserId: state.ownerUserId,
        ownerIsAnonymous: state.ownerIsAnonymous,
        messages: state.messages,
        durationMode: state.durationMode,
        selectedScene: state.selectedScene,
      }),
    },
  ),
);
