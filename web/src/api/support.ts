export type SupportCategory = "bug" | "feature" | "feedback";

export interface SupportAttachment {
  name: string;
  type: string;
  base64: string;
  size: number;
}

export interface SupportTicket {
  id: number;
  number: number;
  title: string;
  category: SupportCategory;
  state: "open" | "closed";
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  content: string;
}

export interface SupportConfig {
  configured: boolean;
  projectId?: string;
}

const EXTERNAL_BASE = (import.meta.env.VITE_SUPPORT_API_URL as string | undefined)
  ?.trim()
  .replace(/\/+$/, "");
const PROJECT_ID = (import.meta.env.VITE_SUPPORT_PROJECT_ID as string | undefined)?.trim();

const STORAGE_KEY = "santa_support_ticket_numbers_v1";

function buildUrls() {
  if (EXTERNAL_BASE) {
    return {
      config: `${EXTERNAL_BASE}/config`,
      tickets: `${EXTERNAL_BASE}/tickets`,
      submit: `${EXTERNAL_BASE}/support`,
    };
  }
  return {
    config: "/api/support/config",
    tickets: "/api/support/tickets",
    submit: "/api/support",
  };
}

function buildHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (PROJECT_ID) {
    headers["X-Project-Id"] = PROJECT_ID;
  }
  return headers;
}

export function getSavedTicketNumbers(): number[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0);
  } catch {
    return [];
  }
}

export function saveTicketNumber(num: number): void {
  try {
    const existing = getSavedTicketNumbers();
    if (!existing.includes(num)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([num, ...existing].slice(0, 50)));
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchSupportConfig(): Promise<SupportConfig> {
  const urls = buildUrls();
  const res = await fetch(urls.config, { headers: buildHeaders() });
  if (!res.ok) return { configured: false };
  return (await res.json()) as SupportConfig;
}

export async function fetchSupportTickets(numbers: number[]): Promise<SupportTicket[]> {
  if (numbers.length === 0) return [];
  const urls = buildUrls();
  const qs = encodeURIComponent(numbers.join(","));
  const res = await fetch(`${urls.tickets}?numbers=${qs}`, {
    headers: buildHeaders(),
  });
  const data = (await res.json()) as { tickets?: SupportTicket[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || "Failed to load your support requests");
  }
  return data.tickets ?? [];
}

export async function submitSupportRequest(payload: {
  title: string;
  category: SupportCategory;
  description: string;
  attachments: Array<{ name: string; type: string; base64: string }>;
  diagnostics: Record<string, unknown>;
  user?: {
    id?: string | null;
    email?: string | null;
    is_anonymous?: boolean;
  };
}): Promise<SupportTicket> {
  const urls = buildUrls();
  const res = await fetch(urls.submit, {
    method: "POST",
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { ticket?: SupportTicket; error?: string };
  if (!res.ok || !data.ticket) {
    throw new Error(data.error || "Failed to submit your request");
  }
  saveTicketNumber(data.ticket.number);
  return data.ticket;
}
