/**
 * Supabase Auth "Send Email" Hook handler for Cloudflare Workers.
 *
 * Verifies the Standard Webhooks HMAC-SHA256 signature from Supabase Auth using
 * Web Crypto API (zero dependencies), then sends branded Santa's Video Workshop
 * auth emails through the existing doggy.email HTTPS programmatic API.
 */

export interface AuthEmailHookEnv {
  SUPABASE_URL: string;
  SUPABASE_SEND_EMAIL_HOOK_SECRET?: string;
  DOGGY_EMAIL_USERNAME?: string;
  DOGGY_EMAIL_API_KEY?: string;
  DOGGY_EMAIL_BASE_URL?: string;
  APP_BASE_URL?: string;
}

interface SupabaseSendEmailEvent {
  user?: {
    id?: string;
    email?: string;
    new_email?: string;
  };
  email_data?: {
    token?: string;
    token_hash?: string;
    token_new?: string;
    token_hash_new?: string;
    redirect_to?: string;
    email_action_type?: string;
    site_url?: string;
  };
}

function hookError(httpCode: number, message: string): Response {
  return new Response(
    JSON.stringify({
      error: {
        http_code: httpCode,
        message,
      },
    }),
    {
      status: httpCode,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyStandardWebhookSignature(
  rawBody: string,
  headers: Headers,
  rawSecret: string,
): Promise<boolean> {
  const webhookId = headers.get("webhook-id")?.trim();
  const webhookTimestamp = headers.get("webhook-timestamp")?.trim();
  const webhookSignature = headers.get("webhook-signature")?.trim();
  if (!webhookId || !webhookTimestamp || !webhookSignature) return false;

  const tsSec = Number(webhookTimestamp);
  if (!Number.isFinite(tsSec)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsSec) > 300) {
    // Reject timestamps older/newer than 5 minutes
    return false;
  }

  // Supabase formats the hook secret as "v1,whsec_<base64>"
  let secretB64 = rawSecret.trim();
  if (secretB64.startsWith("v1,")) {
    secretB64 = secretB64.slice(3);
  }
  if (secretB64.startsWith("whsec_")) {
    secretB64 = secretB64.slice(6);
  }

  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(secretB64);
  } catch {
    return false;
  }

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(signedContent),
  );
  const expectedB64 = bytesToBase64(new Uint8Array(sigBuf));

  const candidates = webhookSignature.split(/\s+/).filter(Boolean);
  for (const entry of candidates) {
    const [version, sig] = entry.split(",", 2);
    if (version === "v1" && sig && timingSafeEqual(sig, expectedB64)) {
      return true;
    }
  }
  return false;
}

function buildAuthEmailCopy(params: {
  actionType: string;
  token: string;
  verifyUrl: string;
}): { subject: string; text: string } {
  const { actionType, token, verifyUrl } = params;

  let subject = token
    ? `${token} is your Santa's Video Workshop code`
    : "Sign in to Santa's Video Workshop";
  let intro = token
    ? "Enter this verification code to sign in to Santa's Video Workshop:"
    : "Click the link below to sign in to Santa's Video Workshop:";

  switch (actionType) {
    case "email_change":
      subject = token
        ? `${token} — Confirm your email for Santa's Video Workshop`
        : "Confirm your email for Santa's Video Workshop";
      intro = token
        ? "Enter this verification code to confirm your email address for Santa's Video Workshop:"
        : "Click the link below to confirm your email address for Santa's Video Workshop:";
      break;
    case "signup":
      subject = token
        ? `${token} — Confirm your Santa's Video Workshop account`
        : "Confirm your Santa's Video Workshop account";
      intro = token
        ? "Welcome to Santa's Video Workshop! Enter this verification code to confirm your account:"
        : "Welcome to Santa's Video Workshop! Click the link below to confirm your account:";
      break;
    case "recovery":
      subject = "Reset your Santa's Video Workshop password";
      intro = "Click the link below to reset your password:";
      break;
    case "reauthentication":
      subject = token
        ? `${token} is your Santa's Video Workshop verification code`
        : "Your Santa's Video Workshop verification code";
      intro = "Use the verification code below to confirm your identity:";
      break;
    default:
      break;
  }

  const lines = ["Ho, ho, ho!", "", intro];

  if (token) {
    lines.push("", `Verification code: ${token}`);
    if (verifyUrl) {
      lines.push("", "Or click this link instead:", verifyUrl);
    }
  } else if (verifyUrl) {
    lines.push("", verifyUrl);
  }

  lines.push(
    "",
    "If you didn't request this email, you can safely ignore it.",
    "",
    "Warm wishes from the North Pole,",
    "Santa's Video Workshop",
  );

  return { subject, text: lines.join("\n") };
}

export async function handleSupabaseSendEmailHook(
  request: Request,
  env: AuthEmailHookEnv,
): Promise<Response> {
  const hookSecret = env.SUPABASE_SEND_EMAIL_HOOK_SECRET?.trim();
  if (!hookSecret) {
    console.error(JSON.stringify({ event: "auth_email_hook_not_configured" }));
    return hookError(500, "Send email hook secret is not configured.");
  }

  if (!env.DOGGY_EMAIL_USERNAME || !env.DOGGY_EMAIL_API_KEY) {
    console.error(JSON.stringify({ event: "auth_email_hook_mailer_not_configured" }));
    return hookError(500, "Email delivery credentials are not configured.");
  }

  const rawBody = await request.text();
  const valid = await verifyStandardWebhookSignature(rawBody, request.headers, hookSecret);
  if (!valid) {
    console.warn(JSON.stringify({ event: "auth_email_hook_invalid_signature" }));
    return hookError(401, "Invalid webhook signature.");
  }

  let payload: SupabaseSendEmailEvent;
  try {
    payload = JSON.parse(rawBody) as SupabaseSendEmailEvent;
  } catch {
    return hookError(400, "Invalid JSON payload.");
  }

  const actionType = payload.email_data?.email_action_type || "magiclink";
  const toEmail =
    actionType === "email_change"
      ? payload.user?.new_email || payload.user?.email || ""
      : payload.user?.email || payload.user?.new_email || "";

  if (!toEmail) {
    return hookError(400, "Missing recipient email address.");
  }

  const token = payload.email_data?.token || payload.email_data?.token_new || "";
  const tokenHash = payload.email_data?.token_hash || payload.email_data?.token_hash_new || "";
  const redirectTo =
    payload.email_data?.redirect_to ||
    payload.email_data?.site_url ||
    env.APP_BASE_URL ||
    "https://meetsanta.app";
  const supabaseBase = env.SUPABASE_URL.replace(/\/+$/, "");

  const verifyParams = new URLSearchParams({
    token: tokenHash,
    type: actionType,
    redirect_to: redirectTo,
  });
  const verifyUrl = `${supabaseBase}/auth/v1/verify?${verifyParams.toString()}`;

  const { subject, text } = buildAuthEmailCopy({ actionType, token, verifyUrl });

  const doggyBase = (
    env.DOGGY_EMAIL_BASE_URL || "https://mail.doggy.email/api/mail/programmatic"
  ).replace(/\/+$/, "");

  try {
    const res = await fetch(`${doggyBase}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": env.DOGGY_EMAIL_API_KEY,
        "X-Username": env.DOGGY_EMAIL_USERNAME,
      },
      body: JSON.stringify({
        to: toEmail,
        subject,
        text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error(
        JSON.stringify({
          event: "auth_email_hook_doggy_failed",
          status: res.status,
          actionType,
          errBody: errBody.slice(0, 200),
        }),
      );
      return hookError(502, `Email delivery failed (${res.status}).`);
    }

    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "auth_email_hook_doggy_error",
        actionType,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return hookError(502, "Failed to reach email delivery service.");
  }
}
