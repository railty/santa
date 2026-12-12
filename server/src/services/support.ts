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

const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const INLINE_PREVIEW_MAX_BYTES = 50 * 1024; // 50 KB
const DIAGNOSTICS_MARKER = "\n\n---\n### Diagnostics";

export function getSupportRepoConfig() {
  const token = (process.env.GITHUB_SUPPORT_TOKEN || process.env.GITHUB_TOKEN || "").trim();
  const repoFull = (
    process.env.GITHUB_REPO ||
    (process.env.GITHUB_REPO_OWNER && process.env.GITHUB_REPO_NAME
      ? `${process.env.GITHUB_REPO_OWNER}/${process.env.GITHUB_REPO_NAME}`
      : "railty/santa")
  ).trim();
  const [owner, repo] = repoFull.split("/");
  const branch = (process.env.GITHUB_BRANCH || "main").trim();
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

function sanitizeFileName(name: string): string {
  const base = name.replace(/^.*[\\/]/, "").trim() || "attachment";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
}

function isImageType(type: string, name: string): boolean {
  return type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name);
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

export async function listSupportTickets(numbers: number[]): Promise<SupportTicket[]> {
  const cfg = getSupportRepoConfig();
  if (!cfg.configured || numbers.length === 0) return [];

  const uniqueNums = Array.from(new Set(numbers.filter((n) => Number.isFinite(n) && n > 0))).slice(
    0,
    30,
  );

  const results = await Promise.all(
    uniqueNums.map(async (num): Promise<SupportTicket | null> => {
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

  return results
    .filter((t): t is SupportTicket => t !== null)
    .sort((a, b) => b.number - a.number);
}

export async function createSupportTicket(
  body: SupportSubmissionInput,
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const cfg = getSupportRepoConfig();
  if (!cfg.configured) {
    return {
      status: 503,
      payload: { error: "Support desk is not configured on the server yet." },
    };
  }

  const title = (body.title || "").trim();
  const description = (body.description || "").trim();
  const category: SupportCategory =
    body.category === "bug" || body.category === "feature" || body.category === "feedback"
      ? body.category
      : "feedback";

  if (!title || title.length > 150) {
    return { status: 400, payload: { error: "Please provide a short title (1–150 characters)." } };
  }
  if (!description || description.length > 8000) {
    return {
      status: 400,
      payload: { error: "Please provide a description (1–8000 characters)." },
    };
  }

  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  if (attachments.length > MAX_ATTACHMENTS) {
    return { status: 400, payload: { error: `You can attach up to ${MAX_ATTACHMENTS} files.` } };
  }

  const attachmentBlocks: string[] = [];
  for (const att of attachments) {
    if (!att?.name || !att?.base64) continue;
    const rawBase64 = stripDataUrlPrefix(att.base64).replace(/\s+/g, "");
    const buf = Buffer.from(rawBase64, "base64");
    if (buf.byteLength > MAX_ATTACHMENT_BYTES) {
      return {
        status: 400,
        payload: { error: `Attachment "${att.name}" exceeds the 5 MB limit.` },
      };
    }

    const safeName = sanitizeFileName(att.name);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const rand = Math.random().toString(36).slice(2, 8);
    const repoPath = `.github/support-assets/${stamp}_${rand}_${safeName}`;

    const uploadRes = await fetch(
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

    if (uploadRes.ok) {
      const rawUrl = `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${repoPath}`;
      if (isImageType(att.type || "", safeName)) {
        attachmentBlocks.push(`![${safeName}](${rawUrl})`);
      } else {
        attachmentBlocks.push(`📎 [${safeName}](${rawUrl})`);
      }
    }

    if (isPreviewableText(att.type || "", safeName) && buf.byteLength <= INLINE_PREVIEW_MAX_BYTES) {
      const lang = codeFenceLang(safeName);
      attachmentBlocks.push(
        `<details><summary>Preview ${safeName}</summary>\n\n\`\`\`${lang}\n${buf.toString("utf-8")}\n\`\`\`\n</details>`,
      );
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
    return {
      status: 502,
      payload: { error: "Unable to submit your request right now. Please try again shortly." },
    };
  }

  const created = (await createRes.json()) as {
    id: number;
    number: number;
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

  return { status: 201, payload: { success: true, ticket } };
}
