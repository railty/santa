export type DurationMode = "15s" | "30s";

export type SantaSceneId =
  | "fireplace_cabin"
  | "toy_workshop"
  | "reindeer_stable"
  | "cookie_kitchen"
  | "mailroom_globe"
  | "northern_lights";

export type SantaSceneSelection = SantaSceneId | "random";

export interface SantaScriptDraft {
  childName: string;
  durationMode: DurationMode;
  sceneId?: SantaSceneSelection;
  lines: string[];
  /** Client-only link to the chat message that holds this script */
  sourceMessageId?: string;
  /** Job ID once this script has been submitted to the queue */
  generatedJobId?: string;
}

export interface VideoJob {
  id: string;
  childName: string;
  durationMode: DurationMode;
  sceneId?: SantaSceneId;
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
  sceneId?: SantaSceneSelection;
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

export interface CreditPricing {
  welcomeCreditCents: number;
  price15sCents: number;
  price30sCents: number;
  allowedTopupCents: number[];
}

export interface CreditLedgerItem {
  id: string;
  deltaCents: number;
  balanceAfterCents: number;
  entryType:
    | "welcome_bonus"
    | "video_charge"
    | "video_refund"
    | "coupon_redeem"
    | "stripe_topup"
    | "stripe_refund"
    | "admin_adjustment";
  referenceId: string | null;
  description: string;
  createdAt: string;
}

export interface CreditSummary {
  balanceCents: number;
  paidBalanceCents?: number;
  promoBalanceCents?: number;
  hasWallet: boolean;
  isAnonymous: boolean;
  stripeEnabled?: boolean;
  pricing: CreditPricing;
  ledger: CreditLedgerItem[];
}
