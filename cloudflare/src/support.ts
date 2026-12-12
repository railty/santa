export type SupportCategory = "bug" | "feature" | "feedback";

export interface SupportAttachmentInput {
  name: string;
  type: string;
  base64: string;
}

export interface SupportSubmissionInput {
  title: string;
  category: SupportCategory;
  description: string;
  attachments?: SupportAttachmentInput[];
  diagnostics?: Record<string, unknown>;
  user?: {
    id?: string | null;
    email?: string | null;
    is_anonymous?: boolean;
  };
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

export interface SupportEnv {
  GITHUB_SUPPORT_TOKEN?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
}

const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const INLINE_PREVIEW_MAX_BYTES = 50 * 1024; // 50 KB
const DIAGNOSTICS_MARKER = "\n\n---\n### Diagnostics";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function getSupportConfig(env: SupportEnv) {
  const token = (env.GITHUB_SUPPORT_TOKEN || env.GITHUB_TOKEN || "").trim();
  const repoFull = (env.GITHUB_REPO || "railty/santa").trim();
  const [owner, repo] = repoFull.split("/");
  const branch = (env.GITHUB_BRANCH || "main").trim();
  return {
    configured: Boolean(token && owner && repo),
    token,
    owner: owner || "",
    repo: repo || "",
    repoFull,
    branch,
  };
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "santa-workshop-support-desk",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

function stripDataUrlPrefix(base64: string): string {
  const idx = base64.indexOf(",");
  return idx >= 0 && base64.slice(0, idx).includes(";base64")
    ? base64.slice(idx + 1)
    : base64;
}

function estimateBase64Bytes(rawBase64: string): number {
  const clean = rawBase64.replace(/\s+/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function decodeBase64Utf8(rawBase64: string): string | null {
  try {
    const binary = atob(rawBase64.replace(/\s+/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return null;
  }
}

function sanitizeFileName(name: string): string {
  const base = name.replace(/^.*[\\/]/, "").trim() || "attachment";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
}

function isImageType(type: string, name: string): boolean {
  return (
    type.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif)$/i.test(name)
  );
}

function isPreviewableText(type: string, name: string): boolean {
  return (
    type.startsWith("text/") ||
    type === "application/json" ||
    /\.(json|txt|csv|md|log|ged)$/i.test(name)
  );
}

function codeFenceLang(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "json") return "json";
  if (ext === "md") return "markdown";
  if (ext === "csv") return "csv";
  return "text";
}

function extractCategoryFromLabels(
  labels: Array<{ name?: string } | string> | undefined,
): SupportCategory {
  for (const label of labels ?? []) {
    const name = (typeof label === "string" ? label : label.name || "").toLowerCase();
    if (name === "bug" || name === "feature" || name === "feedback") {
      return name;
    }
  }
  return "feedback";
}

function cleanUserContent(body: string | null | undefined): string {
  if (!body) return "";
  const idx = body.indexOf(DIAGNOSTICS_MARKER);
  return (idx >= 0 ? body.slice(0, idx) : body).trim();
}

function cleanTicketTitle(title: string): string {
  return title.replace(/^\[(Bug|Feature|Feedback)\]\s*/i, "").trim();
}

async function uploadAttachmentToRepo(
  cfg: ReturnType<typeof getSupportConfig>,
  attachment: SupportAttachmentInput,
): Promise<{ url: string; rawBase64: string; byteLength: number } | null> {
  const rawBase64 = stripDataUrlPrefix(attachment.base64).replace(/\s+/g, "");
  const byteLength = estimateBase64Bytes(rawBase64);
  if (byteLength === 0 || byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error(`Attachment "${attachment.name}" exceeds the 5 MB limit.`);
  }

  const safeName = sanitizeFileName(attachment.name);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const rand = Math.random().toString(36).slice(2, 8);
  const repoPath = `.github/support-assets/${stamp}_${rand}_${safeName}`;

  const res = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encodeURIComponent(repoPath).replace(/%2F/g, "/")}`,
    {
      method: "PUT",
      headers: githubHeaders(cfg.token),
      body: JSON.stringify({
        message: `chore(support): add attachment ${safeName}`,
        content: rawBase64,
        branch: cfg.branch,
      }),
    },
  );

  if (!res.ok) {
    // Non-fatal: fall back to inline preview or skip binary upload if Contents permission isn't enabled
    console.warn(`Support attachment upload failed (${res.status}) for ${safeName}`);
    return null;
  }

  const url = `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${repoPath}`;
  return { url, rawBase64, byteLength };
}

export async function handleSupportConfig(env: SupportEnv): Promise<Response> {
  const cfg = getSupportConfig(env);
  return json({
    configured: cfg.configured,
    projectId: "santa",
    repo: cfg.configured ? cfg.repoFull : undefined,
  });
}

export async function handleSupportTickets(request: Request, env: SupportEnv): Promise<Response> {
  const cfg = getSupportConfig(env);
  if (!cfg.configured) {
    return json({ success: true, tickets: [], configured: false });
  }

  const url = new URL(request.url);
  const rawNumbers = url.searchParams.get("numbers") || "";
  const numbers = Array.from(
    new Set(
      rawNumbers
        .split(",")
        .map((n) => Number.parseInt(n.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ).slice(0, 30);

  if (numbers.length === 0) {
    return json({ success: true, tickets: [] });
  }

  const results = await Promise.all(
    numbers.map(async (num): Promise<SupportTicket | null> => {
      try {
        const res = await fetch(
          `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/issues/${num}`,
          { headers: githubHeaders(cfg.token) },
        );
        if (!res.ok) return null;
        const issue = (await res.json()) as {
          id: number;
          number: number;
          title: string;
          body?: string | null;
          state: "open" | "closed";
          labels?: Array<{ name?: string } | string>;
          pull_request?: unknown;
          created_at: string;
          updated_at: string;
          closed_at: string | null;
        };
        if (issue.pull_request) return null;
        return {
          id: issue.id,
          number: issue.number,
          title: cleanTicketTitle(issue.title),
          category: extractCategoryFromLabels(issue.labels),
          state: issue.state,
          createdAt: issue.created_at,
          updatedAt: issue.updated_at,
          closedAt: issue.closed_at,
          content: cleanUserContent(issue.body),
        };
      } catch {
        return null;
      }
    }),
  );

  const tickets = results
    .filter((t): t is SupportTicket => t !== null)
    .sort((a, b) => b.number - a.number);

  return json({ success: true, tickets });
}

export async function handleSupportSubmit(request: Request, env: SupportEnv): Promise<Response> {
  const cfg = getSupportConfig(env);
  if (!cfg.configured) {
    return json(
      { error: "Support desk is not configured on the server yet." },
      503,
    );
  }

  let body: SupportSubmissionInput;
  try {
    body = (await request.json()) as SupportSubmissionInput;
  } catch {
    return json({ error: "Invalid JSON payload." }, 400);
  }

  const title = (body.title || "").trim();
  const description = (body.description || "").trim();
  const category: SupportCategory =
    body.category === "bug" || body.category === "feature" || body.category === "feedback"
      ? body.category
      : "feedback";

  if (!title || title.length > 150) {
    return json({ error: "Please provide a short title (1–150 characters)." }, 400);
  }
  if (!description || description.length > 8000) {
    return json({ error: "Please provide a description (1–8000 characters)." }, 400);
  }

  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  if (attachments.length > MAX_ATTACHMENTS) {
    return json({ error: `You can attach up to ${MAX_ATTACHMENTS} files.` }, 400);
  }

  const attachmentBlocks: string[] = [];
  for (const att of attachments) {
    if (!att?.name || !att?.base64) continue;
    const rawBase64 = stripDataUrlPrefix(att.base64).replace(/\s+/g, "");
    const byteLength = estimateBase64Bytes(rawBase64);
    if (byteLength > MAX_ATTACHMENT_BYTES) {
      return json({ error: `Attachment "${att.name}" exceeds the 5 MB limit.` }, 400);
    }

    const uploaded = await uploadAttachmentToRepo(cfg, att);
    const safeName = sanitizeFileName(att.name);
    if (uploaded) {
      if (isImageType(att.type || "", safeName)) {
        attachmentBlocks.push(`![${safeName}](${uploaded.url})`);
      } else {
        attachmentBlocks.push(`📎 [${safeName}](${uploaded.url})`);
      }
    }

    if (isPreviewableText(att.type || "", safeName) && byteLength <= INLINE_PREVIEW_MAX_BYTES) {
      const decoded = decodeBase64Utf8(rawBase64);
      if (decoded) {
        const lang = codeFenceLang(safeName);
        attachmentBlocks.push(
          `<details><summary>Preview ${safeName}</summary>\n\n\`\`\`${lang}\n${decoded}\n\`\`\`\n</details>`,
        );
      }
    }
  }

  const sections: string[] = [description];
  if (attachmentBlocks.length > 0) {
    sections.push(`### Attachments\n\n${attachmentBlocks.join("\n\n")}`);
  }

  const diagLines: string[] = [];
  if (body.user) {
    const userSummary = body.user.email
      ? `${body.user.email} (${body.user.id ?? "unknown"})`
      : `Guest (${body.user.id ?? "anonymous"})`;
    diagLines.push(`- **User**: ${userSummary}`);
  }
  if (body.diagnostics && typeof body.diagnostics === "object") {
    for (const [k, v] of Object.entries(body.diagnostics)) {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        diagLines.push(`- **${k}**: ${String(v)}`);
      }
    }
  }

  let issueBody = sections.join("\n\n");
  if (diagLines.length > 0) {
    issueBody += `${DIAGNOSTICS_MARKER}\n${diagLines.join("\n")}`;
  }

  const categoryLabel =
    category === "bug" ? "Bug" : category === "feature" ? "Feature" : "Feedback";

  const createRes = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/issues`,
    {
      method: "POST",
      headers: githubHeaders(cfg.token),
      body: JSON.stringify({
        title: `[${categoryLabel}] ${title}`,
        body: issueBody,
        labels: ["support", category],
      }),
    },
  );

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => "");
    console.error(`GitHub issue creation failed (${createRes.status}): ${errText.slice(0, 300)}`);
    return json(
      { error: "Unable to submit your request right now. Please try again shortly." },
      502,
    );
  }

  const created = (await createRes.json()) as {
    id: number;
    number: number;
    title: string;
    state: "open" | "closed";
    created_at: string;
    updated_at: string;
    closed_at: string | null;
  };

  const ticket: SupportTicket = {
    id: created.id,
    number: created.number,
    title,
    category,
    state: created.state,
    createdAt: created.created_at,
    updatedAt: created.updated_at,
    closedAt: created.closed_at,
    content: description,
  };

  return json({ success: true, ticket }, 201);
}
