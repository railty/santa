import { supabase } from "../lib/supabase";
import type {
  ChatMessageItem,
  ConversationMetadata,
  ConversationRecord,
  ConversationSummary,
} from "../types";

export const CONVERSATION_PROJECT = "santa";

interface AppConversationRow {
  id: string;
  project: string;
  user_id: string;
  title: string;
  preview: string | null;
  messages?: unknown;
  metadata: Record<string, unknown> | null;
  pinned: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapSummary(row: AppConversationRow): ConversationSummary {
  return {
    id: row.id,
    project: row.project,
    title: row.title,
    preview: row.preview,
    pinned: Boolean(row.pinned),
    metadata: (row.metadata ?? {}) as ConversationMetadata,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRecord(row: AppConversationRow): ConversationRecord {
  const rawMessages = Array.isArray(row.messages)
    ? (row.messages as ChatMessageItem[])
    : [];
  return {
    ...mapSummary(row),
    messages: rawMessages,
  };
}

async function getCurrentUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

export async function listConversations(limit = 50): Promise<ConversationSummary[]> {
  if (!supabase) return [];
  const userId = await getCurrentUserId();
  if (!userId) return [];

  const { data, error } = await supabase
    .from("app_conversations")
    .select("id, project, user_id, title, preview, metadata, pinned, archived_at, created_at, updated_at")
    .eq("project", CONVERSATION_PROJECT)
    .eq("user_id", userId)
    .is("archived_at", null)
    .order("pinned", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message || "Failed to load conversations");
  }

  return ((data ?? []) as AppConversationRow[]).map(mapSummary);
}

export async function getConversation(id: string): Promise<ConversationRecord | null> {
  if (!supabase) return null;
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from("app_conversations")
    .select("id, project, user_id, title, preview, messages, metadata, pinned, archived_at, created_at, updated_at")
    .eq("id", id)
    .eq("project", CONVERSATION_PROJECT)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || "Failed to load conversation");
  }

  return data ? mapRecord(data as AppConversationRow) : null;
}

export async function upsertConversation(input: {
  id: string;
  title: string;
  preview: string | null;
  messages: ChatMessageItem[];
  metadata: ConversationMetadata;
}): Promise<ConversationSummary | null> {
  if (!supabase) return null;
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from("app_conversations")
    .upsert(
      {
        id: input.id,
        project: CONVERSATION_PROJECT,
        user_id: userId,
        title: input.title,
        preview: input.preview,
        messages: input.messages,
        metadata: input.metadata,
      },
      { onConflict: "id" },
    )
    .select("id, project, user_id, title, preview, metadata, pinned, archived_at, created_at, updated_at")
    .single();

  if (error) {
    throw new Error(error.message || "Failed to save conversation");
  }

  return mapSummary(data as AppConversationRow);
}

export async function deleteConversation(id: string): Promise<void> {
  if (!supabase) return;
  const userId = await getCurrentUserId();
  if (!userId) return;

  const { error } = await supabase
    .from("app_conversations")
    .delete()
    .eq("id", id)
    .eq("project", CONVERSATION_PROJECT)
    .eq("user_id", userId);

  if (error) {
    throw new Error(error.message || "Failed to delete conversation");
  }
}

export async function renameConversation(id: string, title: string): Promise<void> {
  if (!supabase) return;
  const userId = await getCurrentUserId();
  if (!userId) return;

  const trimmed = title.trim();
  if (!trimmed) return;

  const { error } = await supabase
    .from("app_conversations")
    .update({ title: trimmed })
    .eq("id", id)
    .eq("project", CONVERSATION_PROJECT)
    .eq("user_id", userId);

  if (error) {
    throw new Error(error.message || "Failed to rename conversation");
  }
}
