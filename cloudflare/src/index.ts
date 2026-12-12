import serverPkg from "../../server/package.json";
import {
  handleSupportConfig,
  handleSupportSubmit,
  handleSupportTickets,
} from "./support";

interface WorkerEnv extends Env {
  R2_PUBLIC_BASE_URL?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_SUPPORT_TOKEN?: string;
  GITHUB_TOKEN?: string;
  GITHUB_BRANCH?: string;
}

type DurationMode = "15s" | "30s";
type DbJobStatus = "queued" | "processing" | "uploading" | "completed" | "failed";

interface SantaVideoJobRow {
  id: string;
  user_id: string;
  notify_email: string;
  provider: string;
  status: DbJobStatus;
  stage: string;
  progress: number;
  child_name: string;
  duration_mode: DurationMode;
  r2_key: string | null;
  video_url: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface VerifiedUser {
  id: string;
  email: string;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function mapDbStatus(status: DbJobStatus): "queued" | "running" | "completed" | "failed" {
  if (status === "processing" || status === "uploading") return "running";
  return status;
}

function rowToVideoJob(row: SantaVideoJobRow, env: WorkerEnv) {
  let videoUrl = row.video_url ?? undefined;
  if (row.status === "completed" && row.r2_key) {
    if (env.R2_PUBLIC_BASE_URL) {
      videoUrl = `${env.R2_PUBLIC_BASE_URL.replace(/\/+$/, "")}/${row.r2_key.replace(/^\/+/, "")}`;
    } else {
      // Stream directly from the native R2 binding with full HTTP Range support
      videoUrl = `/api/media/${row.r2_key.replace(/^\/+/, "")}`;
    }
  }

  return {
    id: row.id,
    childName: row.child_name,
    durationMode: row.duration_mode,
    provider: row.provider,
    status: mapDbStatus(row.status),
    stage: row.stage,
    progress: row.progress,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    videoUrl,
    error: row.error_message ?? undefined,
  };
}

function supabaseHeaders(env: WorkerEnv): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
}

async function verifyAuthenticatedUser(
  request: Request,
  env: WorkerEnv,
): Promise<{ ok: true; user: VerifiedUser } | { ok: false; status: number; error: string }> {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: "Please sign in with your email or Google before generating a video.",
    };
  }

  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/user`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    return { ok: false, status: 401, error: "Your session expired. Please sign in again." };
  }

  const user = (await res.json()) as { id?: string; email?: string; is_anonymous?: boolean };
  if (!user.id || !user.email || user.is_anonymous) {
    return {
      ok: false,
      status: 403,
      error: "Please add your email or continue with Google so we can email you when the video is ready.",
    };
  }

  return { ok: true, user: { id: user.id, email: user.email } };
}

async function sendQueuedEmail(
  env: WorkerEnv,
  params: { to: string; childName: string; jobId: string; durationMode: DurationMode; origin: string },
): Promise<void> {
  if (!env.DOGGY_EMAIL_USERNAME || !env.DOGGY_EMAIL_API_KEY) return;

  const baseUrl = (env.DOGGY_EMAIL_BASE_URL || "https://mail.doggy.email/api/mail/programmatic").replace(
    /\/+$/,
    "",
  );
  const appBase = (env.APP_BASE_URL || params.origin).replace(/\/+$/, "");
  const watchUrl = `${appBase}/video/${params.jobId}`;

  let sent = false;
  try {
    const res = await fetch(`${baseUrl}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": env.DOGGY_EMAIL_API_KEY,
        "X-Username": env.DOGGY_EMAIL_USERNAME,
      },
      body: JSON.stringify({
        to: params.to,
        subject: `Santa is filming ${params.childName}'s Christmas video!`,
        text: [
          "Ho, ho, ho!",
          "",
          `Santa's elves have received your request and added ${params.childName}'s personalized ${params.durationMode} Christmas video to the North Pole filming queue.`,
          "",
          "You don't need to keep the page open — we'll send you another email with the direct link as soon as it's ready to watch and download.",
          "",
          "You can check the status anytime here:",
          watchUrl,
          "",
          "Warm wishes from the North Pole,",
          "Santa's Video Workshop",
        ].join("\n"),
      }),
    });
    sent = res.ok;
    if (!res.ok) {
      console.error(JSON.stringify({ event: "queued_email_failed", status: res.status, jobId: params.jobId }));
    }
  } catch (err) {
    console.error(JSON.stringify({ event: "queued_email_error", error: String(err), jobId: params.jobId }));
  }

  // Record email delivery status on santa_video_jobs
  await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_video_jobs?id=eq.${encodeURIComponent(params.jobId)}`,
    {
      method: "PATCH",
      headers: supabaseHeaders(env),
      body: JSON.stringify({
        queued_email_status: sent ? "sent" : "failed",
        queued_email_sent_at: sent ? new Date().toISOString() : null,
      }),
    },
  ).catch(() => {});
}

async function triggerGitHubWorker(env: WorkerEnv, jobId: string): Promise<void> {
  if (!env.GITHUB_DISPATCH_TOKEN || !env.GITHUB_REPO) return;

  try {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        "User-Agent": "santa-workshop-worker",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        event_type: "santa-video-queued",
        client_payload: { job_id: jobId },
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error(
        JSON.stringify({
          event: "github_dispatch_failed",
          status: res.status,
          body: body.slice(0, 200),
          jobId,
        }),
      );
    }
  } catch (err) {
    console.error(
      JSON.stringify({ event: "github_dispatch_error", error: String(err), jobId }),
    );
  }
}

function buildSantaSystemPrompt(durationMode: DurationMode): string {
  const lineCount = durationMode === "15s" ? 2 : 4;
  const timingHint =
    durationMode === "15s"
      ? "2 natural spoken lines (~7-8 seconds each, ~15-20 words per line, total ~35 words for a 15-second video)"
      : "4 natural spoken lines (~7-8 seconds each, ~15-22 words per line, total ~65-80 words for a 30-second video)";

  return `You are Santa's Workshop Script Writer helping a parent craft a warm, magical, personalized spoken video message from Santa Claus for their child.

Rules:
1. Read the conversation and extract the child's name, age (if given), and all personal details the parent shared (good deeds, siblings, hobbies, languages, etc.).
2. If the parent hasn't given a child's name or any details yet, warmly ask for the child's name and 1-3 things they'd like Santa to mention, and set "lines" to null.
3. Once you have the child's name (and ideally at least one detail), write Santa's spoken script as ${timingHint}.
   - Start Line 1 with a joyful Santa greeting ("Ho, ho, ho! Merry Christmas, <Name>! ...")
   - Weave in every personal detail naturally, warmly, and age-appropriately.
   - End the final line with a cozy Christmas Eve sign-off and "Ho, ho, ho!"
   - Keep sentences easy to speak aloud with clear rhythm and natural lip-sync (avoid hard tongue-twisters, URLs, or stage directions inside the spoken lines).
   - If the user asks to revise an earlier draft, update the lines accordingly while keeping what they liked.
4. Always respond with ONLY a valid JSON object matching this exact schema (no markdown fences, no extra prose outside the JSON):
{
  "reply": "A short, cheerful 1-2 sentence message to the parent explaining what you drafted or updated.",
  "childName": "Child's first name (or null if unknown)",
  "lines": ${lineCount === 2 ? '["Line 1...", "Line 2..."]' : '["Line 1...", "Line 2...", "Line 3...", "Line 4..."]'} // or null if you still need the child's info
}`;
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("LLM did not return a JSON object.");
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
}

async function handleChat(request: Request, env: WorkerEnv): Promise<Response> {
  if (!env.OPENAI_API_KEY) {
    return json({ error: "OPENAI_API_KEY secret is not configured on the Worker." }, 500);
  }

  let body: { messages?: Array<{ role: "user" | "assistant"; text: string }>; durationMode?: DurationMode };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: "messages must be a non-empty array" }, 400);
  }

  const durationMode: DurationMode = body.durationMode === "15s" ? "15s" : "30s";
  const baseUrl = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = env.OPENAI_MODEL || "gpt-4o-mini";

  const llmRes = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      max_tokens: 4096,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: buildSantaSystemPrompt(durationMode) },
        ...body.messages.map((m) => ({ role: m.role, content: m.text })),
      ],
    }),
  });

  if (!llmRes.ok) {
    const errText = await llmRes.text().catch(() => "");
    console.error(JSON.stringify({ event: "llm_error", status: llmRes.status, body: errText.slice(0, 300) }));
    return json({ error: `Santa's script writer returned HTTP ${llmRes.status}` }, 502);
  }

  const llmData = (await llmRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = llmData.choices?.[0]?.message?.content?.trim() || "";
  if (!rawText) {
    return json({ error: "LLM returned an empty response." }, 502);
  }

  try {
    const parsed = extractJsonObject(rawText);
    const reply = typeof parsed.reply === "string" ? parsed.reply : rawText;
    const childName = typeof parsed.childName === "string" ? parsed.childName.trim() : "";
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.filter((l): l is string => typeof l === "string" && l.trim().length > 0).map((l) => l.trim())
      : [];

    if (childName && lines.length > 0) {
      return json({ reply, script: { childName, durationMode, lines } });
    }
    return json({ reply, script: null });
  } catch {
    return json({ reply: rawText, script: null });
  }
}

async function handleCreateVideo(
  request: Request,
  env: WorkerEnv,
  ctx: ExecutionContext,
): Promise<Response> {
  const auth = await verifyAuthenticatedUser(request, env);
  if (!auth.ok) {
    return json({ error: auth.error }, auth.status);
  }

  let body: { childName?: string; lines?: string[]; durationMode?: DurationMode };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const childName = typeof body.childName === "string" ? body.childName.trim() : "";
  const lines = Array.isArray(body.lines)
    ? body.lines.filter((l): l is string => typeof l === "string" && l.trim().length > 0).map((l) => l.trim())
    : [];
  const durationMode: DurationMode = body.durationMode === "15s" ? "15s" : "30s";

  if (!childName || lines.length === 0 || lines.length > 6) {
    return json({ error: "Invalid video request: childName and 1-6 script lines are required." }, 400);
  }

  const insertRes = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_video_jobs`, {
    method: "POST",
    headers: {
      ...supabaseHeaders(env),
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      user_id: auth.user.id,
      notify_email: auth.user.email,
      provider: env.JOB_TARGET_PROVIDER || "any",
      status: "queued",
      stage: "Queued in Santa's workshop — waiting for the next available elf...",
      progress: 5,
      child_name: childName,
      duration_mode: durationMode,
      payload: { childName, lines, durationMode },
    }),
  });

  if (!insertRes.ok) {
    const errText = await insertRes.text().catch(() => "");
    console.error(JSON.stringify({ event: "enqueue_failed", status: insertRes.status, errText }));
    return json({ error: "Failed to enqueue video job" }, 500);
  }

  const rows = (await insertRes.json()) as SantaVideoJobRow[];
  const row = rows[0];
  if (!row) {
    return json({ error: "Failed to enqueue video job" }, 500);
  }

  const origin = new URL(request.url).origin;
  ctx.waitUntil(
    Promise.all([
      sendQueuedEmail(env, {
        to: auth.user.email,
        childName,
        jobId: row.id,
        durationMode,
        origin,
      }),
      triggerGitHubWorker(env, row.id),
    ]),
  );

  return json({ job: rowToVideoJob(row, env) }, 202);
}

async function handleGetJob(jobId: string, env: WorkerEnv): Promise<Response> {
  const res = await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_video_jobs?id=eq.${encodeURIComponent(jobId)}&limit=1`,
    { headers: supabaseHeaders(env) },
  );

  if (!res.ok) {
    return json({ error: "Job not found" }, 404);
  }

  const rows = (await res.json()) as SantaVideoJobRow[];
  const row = rows[0];
  if (!row) {
    return json({ error: "Job not found" }, 404);
  }

  return json({ job: rowToVideoJob(row, env) });
}

async function handleMyJobs(request: Request, env: WorkerEnv): Promise<Response> {
  const auth = await verifyAuthenticatedUser(request, env);
  if (!auth.ok) {
    return json({ error: auth.error }, auth.status);
  }

  const res = await fetch(
    `${env.SUPABASE_URL.replace(/\/+$/, "")}/rest/v1/santa_video_jobs?user_id=eq.${encodeURIComponent(auth.user.id)}&order=created_at.desc&limit=20`,
    { headers: supabaseHeaders(env) },
  );

  if (!res.ok) {
    return json({ error: "Failed to fetch your videos" }, 500);
  }

  const rows = (await res.json()) as SantaVideoJobRow[];
  return json({ jobs: rows.map((r) => rowToVideoJob(r, env)) });
}

async function handleR2Media(request: Request, r2Key: string, env: WorkerEnv): Promise<Response> {
  const cleanKey = decodeURIComponent(r2Key).replace(/^\/+/, "");
  if (!cleanKey || cleanKey.includes("..")) {
    return new Response("Invalid media key", { status: 400 });
  }

  const rangeHeader = request.headers.get("Range");

  if (request.method === "HEAD") {
    const head = await env.SANTA_BUCKET.head(cleanKey);
    if (!head) return new Response("Not found", { status: 404 });
    const headers = new Headers();
    head.writeHttpMetadata(headers);
    headers.set("ETag", head.httpEtag);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Length", String(head.size));
    return new Response(null, { status: 200, headers });
  }

  let object: R2ObjectBody | null;
  let rangeStart = 0;
  let rangeEnd: number | undefined;
  let isPartial = false;

  if (rangeHeader && rangeHeader.startsWith("bytes=")) {
    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Number(match[2]) : undefined;
      rangeStart = start;
      rangeEnd = end;
      isPartial = true;
      object = await env.SANTA_BUCKET.get(cleanKey, {
        range: end !== undefined ? { offset: start, length: end - start + 1 } : { offset: start },
      });
    } else {
      object = await env.SANTA_BUCKET.get(cleanKey);
    }
  } else {
    object = await env.SANTA_BUCKET.get(cleanKey);
  }

  if (!object) {
    return new Response("Video not found", { status: 404 });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "video/mp4");
  }
  headers.set("ETag", object.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");

  if (isPartial) {
    const end = rangeEnd !== undefined ? Math.min(rangeEnd, object.size - 1) : object.size - 1;
    const contentLength = Math.max(0, end - rangeStart + 1);
    headers.set("Content-Range", `bytes ${rangeStart}-${end}/${object.size}`);
    headers.set("Content-Length", String(contentLength));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set("Content-Length", String(object.size));
  return new Response(object.body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, runtime: "cloudflare-workers" });
    }

    if (pathname === "/api/config" && request.method === "GET") {
      return json({
        version: serverPkg.version,
        llm: {
          provider: "openai-compat",
          model: env.OPENAI_MODEL || "gemini-2.5-flash",
        },
        video: {
          provider: env.JOB_TARGET_PROVIDER || "any",
          displayName: "North Pole GPU Queue",
        },
        postprocess: {
          outroEnabled: true,
          bgmEnabled: true,
        },
        queue: {
          mode: "supabase",
          emailEnabled: Boolean(env.DOGGY_EMAIL_USERNAME && env.DOGGY_EMAIL_API_KEY),
        },
      });
    }

    if (pathname === "/api/support/config" && request.method === "GET") {
      return handleSupportConfig(env);
    }

    if (pathname === "/api/support/tickets" && request.method === "GET") {
      return handleSupportTickets(request, env);
    }

    if (pathname === "/api/support" && request.method === "POST") {
      return handleSupportSubmit(request, env);
    }

    if (pathname === "/api/santa-avatar" && request.method === "GET") {
      return env.ASSETS.fetch(new URL("/santa-avatar.jpg", request.url));
    }

    if (pathname === "/api/chat" && request.method === "POST") {
      return handleChat(request, env);
    }

    if (pathname === "/api/videos" && request.method === "POST") {
      return handleCreateVideo(request, env, ctx);
    }

    if (pathname === "/api/my-jobs" && request.method === "GET") {
      return handleMyJobs(request, env);
    }

    const jobEventsMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/events$/);
    if (jobEventsMatch && request.method === "GET") {
      // Client automatically falls back to clean 4s polling on GET /api/jobs/:id
      return json({ error: "Use polling on /api/jobs/:id" }, 501);
    }

    const jobMatch = pathname.match(/^\/api\/jobs\/([^/]+)$/);
    if (jobMatch && request.method === "GET") {
      return handleGetJob(decodeURIComponent(jobMatch[1]), env);
    }

    if (pathname.startsWith("/api/media/") && (request.method === "GET" || request.method === "HEAD")) {
      return handleR2Media(request, pathname.slice("/api/media/".length), env);
    }

    // All non-API routes serve the Vite React SPA static assets
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<WorkerEnv>;
