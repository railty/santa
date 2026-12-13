import { config } from "../config.js";

export interface SendEmailResult {
  sent: boolean;
  skipped?: boolean;
  error?: string;
}

/**
 * Sends a transactional email via doggy.email programmatic API:
 *   POST https://mail.doggy.email/api/mail/programmatic/send
 *   Headers: X-API-Key, X-Username
 */
export async function sendDoggyEmail(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<SendEmailResult> {
  if (!config.email.enabled) {
    console.log(`[email] skipped (DOGGY_EMAIL_* not configured): "${params.subject}" -> ${params.to}`);
    return { sent: false, skipped: true };
  }

  try {
    const res = await fetch(`${config.email.baseUrl}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": config.email.apiKey,
        "X-Username": config.email.username,
      },
      body: JSON.stringify({
        to: params.to,
        subject: params.subject,
        text: params.text,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const errMsg = `doggy.email returned ${res.status}: ${body.slice(0, 200)}`;
      console.error("[email] send failed:", errMsg);
      return { sent: false, error: errMsg };
    }

    return { sent: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[email] network error:", errMsg);
    return { sent: false, error: errMsg };
  }
}

export function buildWatchUrl(jobId: string): string {
  return `${config.appBaseUrl}/video/${jobId}`;
}

export async function sendVideoQueuedEmail(params: {
  to: string;
  childName: string;
  jobId: string;
  durationMode: "15s" | "30s";
}): Promise<SendEmailResult> {
  const watchUrl = buildWatchUrl(params.jobId);
  return sendDoggyEmail({
    to: params.to,
    subject: `Santa is filming ${params.childName}'s Christmas video!`,
    text: [
      `Ho, ho, ho!`,
      ``,
      `Santa's elves have received your request and added ${params.childName}'s personalized ${params.durationMode} Christmas video to the North Pole filming queue.`,
      ``,
      `You don't need to keep the page open — we'll send you another email with the direct link as soon as it's ready to watch and download.`,
      ``,
      `You can check the status anytime here:`,
      watchUrl,
      ``,
      `Warm wishes from the North Pole,`,
      `Santa's Video Workshop`,
    ].join("\n"),
  });
}

export async function sendVideoReadyEmail(params: {
  to: string;
  childName: string;
  jobId: string;
}): Promise<SendEmailResult> {
  const watchUrl = buildWatchUrl(params.jobId);
  return sendDoggyEmail({
    to: params.to,
    subject: `Your Santa video for ${params.childName} is ready!`,
    text: [
      `Ho, ho, ho!`,
      ``,
      `Santa's personalized Christmas video for ${params.childName} is ready to watch and download!`,
      ``,
      `Watch & download your video here:`,
      watchUrl,
      ``,
      `Merry Christmas from the North Pole,`,
      `Santa's Video Workshop`,
    ].join("\n"),
  });
}

export async function sendVideoFailedEmail(params: {
  to: string;
  childName: string;
  jobId: string;
  refundedCents?: number;
}): Promise<SendEmailResult> {
  const retryUrl = config.appBaseUrl;
  const refundLine =
    params.refundedCents && params.refundedCents > 0
      ? `Good news: your $${(params.refundedCents / 100).toFixed(2)} credit has been automatically refunded to your account.`
      : null;
  return sendDoggyEmail({
    to: params.to,
    subject: `Santa's workshop hit a snag with ${params.childName}'s video`,
    text: [
      `Hi there,`,
      ``,
      `We're sorry — Santa's elves ran into a technical hiccup while filming ${params.childName}'s Christmas video, and our automatic retries were unable to finish it.`,
      ...(refundLine ? [``, refundLine] : []),
      ``,
      `Please try submitting your request again here:`,
      retryUrl,
      ``,
      `Job reference: ${params.jobId}`,
      ``,
      `Warm wishes from the North Pole,`,
      `Santa's Video Workshop`,
    ].join("\n"),
  });
}
