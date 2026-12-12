import type { DurationMode, SantaScriptDraft, ServerConfig, VideoJob } from "../types";

export async function fetchServerConfig(): Promise<ServerConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error("Failed to load server config");
  return res.json();
}

export async function sendSantaChat(
  messages: Array<{ role: "user" | "assistant"; text: string }>,
  durationMode: DurationMode,
): Promise<{ reply: string; script: SantaScriptDraft | null }> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, durationMode }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to contact Santa's script writer");
  }
  return data;
}

export async function startVideoGeneration(
  script: SantaScriptDraft,
): Promise<VideoJob> {
  const res = await fetch("/api/videos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(script),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to start video generation");
  }
  return data.job;
}

export async function fetchJob(jobId: string): Promise<VideoJob> {
  const res = await fetch(`/api/jobs/${jobId}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to fetch job status");
  }
  return data.job;
}

/**
 * Subscribe to live job updates via Server-Sent Events, with automatic polling fallback
 * if the SSE connection drops during a long render.
 */
export function subscribeToJob(
  jobId: string,
  onUpdate: (job: VideoJob) => void,
): () => void {
  let closed = false;
  let pollTimer: number | null = null;
  let es: EventSource | null = null;

  const stop = () => {
    closed = true;
    if (es) {
      es.close();
      es = null;
    }
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPollingFallback = () => {
    if (closed || pollTimer !== null) return;
    pollTimer = window.setInterval(async () => {
      if (closed) return;
      try {
        const job = await fetchJob(jobId);
        onUpdate(job);
        if (job.status === "completed" || job.status === "failed") {
          stop();
        }
      } catch {
        // retry on next tick
      }
    }, 4000);
  };

  try {
    es = new EventSource(`/api/jobs/${jobId}/events`);
    es.onmessage = (event) => {
      if (closed) return;
      try {
        const job = JSON.parse(event.data) as VideoJob;
        onUpdate(job);
        if (job.status === "completed" || job.status === "failed") {
          stop();
        }
      } catch {
        // ignore malformed event
      }
    };
    es.onerror = () => {
      if (es) {
        es.close();
        es = null;
      }
      startPollingFallback();
    };
  } catch {
    startPollingFallback();
  }

  return stop;
}
