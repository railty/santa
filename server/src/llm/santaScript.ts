import {
  completeSimple,
  getEnvApiKey,
  getModel,
  getModels,
  type Api,
  type Context,
  type KnownProvider,
  type Message,
  type Model,
} from "@mariozechner/pi-ai";
import { z } from "zod";
import { config } from "../config.js";
import { loadPrompt } from "../prompts.js";

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface SantaScriptDraft {
  childName: string;
  durationMode: "15s" | "30s";
  lines: string[];
}

export interface SantaChatResult {
  reply: string;
  script: SantaScriptDraft | null;
}

const LlmResponseSchema = z.object({
  reply: z.string(),
  childName: z.string().optional().nullable(),
  lines: z.array(z.string().min(1)).optional().nullable(),
});

function buildCustomOpenAICompatModel(modelId: string, baseUrl: string): Model<"openai-completions"> {
  return {
    id: modelId,
    name: modelId,
    api: "openai-completions",
    provider: "openai",
    baseUrl: baseUrl || "https://api.openai.com/v1",
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 4096,
    compat: {
      supportsDeveloperRole: false,
      supportsStore: false,
    },
  };
}

function resolveLlmModel(): { model: Model<Api>; apiKey: string | undefined } {
  const provider = config.llm.provider as KnownProvider;
  const modelId = config.llm.model;
  const customBaseUrl = config.llm.baseUrl;

  // Custom OpenAI-compatible endpoint (OPENAI_BASE_URL + OPENAI_MODEL + OPENAI_API_KEY)
  if (customBaseUrl && (provider === "openai" || !process.env.LLM_PROVIDER)) {
    const apiKey = config.llm.openaiApiKey || getEnvApiKey("openai");
    if (!apiKey) {
      throw new Error("Missing OPENAI_API_KEY in .env for OPENAI_BASE_URL.");
    }
    return {
      model: buildCustomOpenAICompatModel(modelId, customBaseUrl),
      apiKey,
    };
  }

  // Built-in pi-ai provider/model lookup
  const providerModels = getModels(provider);
  const found =
    providerModels.find((m) => m.id === modelId) ??
    (getModel(provider as any, modelId as any) as Model<Api> | undefined);

  if (!found) {
    // Allow arbitrary OpenAI model IDs even without a custom base URL
    if (provider === "openai") {
      const apiKey = config.llm.openaiApiKey || getEnvApiKey("openai");
      if (!apiKey) {
        throw new Error("Missing OPENAI_API_KEY in .env.");
      }
      return {
        model: buildCustomOpenAICompatModel(modelId, "https://api.openai.com/v1"),
        apiKey,
      };
    }
    throw new Error(
      `Unknown LLM model "${modelId}" for provider "${provider}". Check LLM_PROVIDER and LLM_MODEL in .env.`,
    );
  }

  const apiKey = getEnvApiKey(provider);
  if (!apiKey) {
    throw new Error(
      `Missing API key for LLM_PROVIDER="${provider}". Please set the corresponding key in .env (e.g. OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY).`,
    );
  }

  return {
    model: customBaseUrl ? { ...found, baseUrl: customBaseUrl } : found,
    apiKey,
  };
}

function buildSystemPrompt(durationMode: "15s" | "30s"): string {
  const lineCount = durationMode === "15s" ? 2 : 4;
  const timingHint =
    durationMode === "15s"
      ? "2 natural spoken lines (~7-8 seconds each, ~15-20 words per line, total ~35 words for a 15-second video)"
      : "4 natural spoken lines (~7-8 seconds each, ~15-22 words per line, total ~65-80 words for a 30-second video)";
  const linesExample =
    lineCount === 2
      ? '["Line 1...", "Line 2..."]'
      : '["Line 1...", "Line 2...", "Line 3...", "Line 4..."]';

  return loadPrompt("llm-santa-script.md", { timingHint, linesExample });
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  // Strip optional markdown code fences if the model included them
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("LLM did not return a JSON object.");
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

export async function generateSantaScriptChat(
  history: ChatTurn[],
  durationMode: "15s" | "30s",
): Promise<SantaChatResult> {
  const { model, apiKey } = resolveLlmModel();

  const messages: Message[] = history.map((turn, idx) => {
    const timestamp = Date.now() - (history.length - idx) * 1000;
    if (turn.role === "user") {
      return {
        role: "user",
        content: turn.text,
        timestamp,
      };
    }
    return {
      role: "assistant",
      content: [{ type: "text", text: turn.text }],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "stop",
      timestamp,
    };
  });

  const context: Context = {
    systemPrompt: buildSystemPrompt(durationMode),
    messages,
  };

  const response = await completeSimple(model, context, {
    apiKey,
    temperature: 0.7,
    maxTokens: 1024,
  });

  if (response.stopReason === "error") {
    throw new Error(response.errorMessage || "LLM call failed.");
  }

  const rawText = response.content
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();

  if (!rawText) {
    throw new Error("LLM returned an empty response.");
  }

  let parsed: z.infer<typeof LlmResponseSchema>;
  try {
    parsed = LlmResponseSchema.parse(extractJsonObject(rawText));
  } catch {
    // Graceful fallback if model answered in plain text
    return {
      reply: rawText,
      script: null,
    };
  }

  if (parsed.childName && parsed.lines && parsed.lines.length > 0) {
    return {
      reply: parsed.reply,
      script: {
        childName: parsed.childName.trim(),
        durationMode,
        lines: parsed.lines.map((l) => l.trim()).filter(Boolean),
      },
    };
  }

  return {
    reply: parsed.reply,
    script: null,
  };
}
