export type DurationMode = "15s" | "30s";

export interface SantaScriptDraft {
  childName: string;
  durationMode: DurationMode;
  lines: string[];
}

export interface VideoJob {
  id: string;
  childName: string;
  durationMode: DurationMode;
  provider: string;
  status: "queued" | "running" | "completed" | "failed";
  stage: string;
  progress: number;
  createdAt: string;
  updatedAt: string;
  videoUrl?: string;
  durationSec?: number;
  error?: string;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  script?: SantaScriptDraft | null;
  job?: VideoJob | null;
  createdAt: number;
}

export interface ConversationMetadata {
  durationMode?: DurationMode;
  childName?: string;
  [key: string]: unknown;
}

export interface ConversationSummary {
  id: string;
  project: string;
  title: string;
  preview: string | null;
  pinned: boolean;
  metadata: ConversationMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationRecord extends ConversationSummary {
  messages: ChatMessageItem[];
}

export interface ServerConfig {
  version?: string;
  llm: {
    provider: string;
    model: string;
  };
  video: {
    provider: string;
    displayName: string;
  };
  postprocess: {
    outroEnabled: boolean;
    bgmEnabled: boolean;
  };
  queue?: {
    mode: "supabase" | "memory";
    emailEnabled: boolean;
  };
}
