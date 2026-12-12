import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { config } from "./config.js";
import { jobStore, type VideoJob } from "./jobs/jobStore.js";
import { generateSantaScriptChat } from "./llm/santaScript.js";
import { masterVideo } from "./postprocess/ffmpeg.js";
import { getVideoProvider } from "./providers/index.js";

const app = express();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// Serve generated videos with Range support for smooth HTML5 <video> playback
fs.mkdirSync(config.mediaOutDir, { recursive: true });
app.use("/media", express.static(config.mediaOutDir));

// Serve Santa portrait thumbnail for the chat UI avatar
app.get("/api/santa-avatar", (_req, res) => {
  if (fs.existsSync(config.assets.santaPortraitPath)) {
    res.sendFile(config.assets.santaPortraitPath);
    return;
  }
  res.status(404).end();
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/config", (_req, res) => {
  const provider = getVideoProvider();
  res.json({
    llm: {
      provider: config.llm.provider,
      model: config.llm.model,
    },
    video: {
      provider: provider.name,
      displayName: provider.displayName,
    },
    postprocess: {
      outroEnabled: config.postprocess.enableOutro && fs.existsSync(config.postprocess.outroClipPath),
      bgmEnabled: config.postprocess.enableBgm && fs.existsSync(config.postprocess.bgmFilePath),
    },
  });
});

const ChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().min(1),
      }),
    )
    .min(1),
  durationMode: z.enum(["15s", "30s"]).default("30s"),
});

app.post("/api/chat", async (req, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat request", details: parsed.error.flatten() });
    return;
  }

  try {
    const result = await generateSantaScriptChat(parsed.data.messages, parsed.data.durationMode);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate Santa script";
    console.error("[/api/chat] error:", err);
    res.status(500).json({ error: message });
  }
});

const GenerateVideoSchema = z.object({
  childName: z.string().trim().min(1).max(80),
  lines: z.array(z.string().trim().min(1)).min(1).max(6),
  durationMode: z.enum(["15s", "30s"]).default("30s"),
});

function slugify(text: string): string {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "kid"
  );
}

async function runVideoJob(
  jobId: string,
  params: { childName: string; lines: string[]; durationMode: "15s" | "30s" },
): Promise<void> {
  const provider = getVideoProvider();
  const slug = slugify(params.childName);
  const shortId = jobId.slice(0, 8);
  const workDir = path.join(config.mediaOutDir, "_work", `${slug}_${shortId}`);
  const finalFileName = `santa_for_${slug}_${params.durationMode}_${shortId}.mp4`;
  const finalPath = path.join(config.mediaOutDir, finalFileName);

  jobStore.update(jobId, {
    status: "running",
    stage: `Starting ${provider.displayName}...`,
    progress: 10,
  });

  try {
    const { rawVideoPath } = await provider.generate({
      jobId,
      childName: params.childName,
      lines: params.lines,
      durationMode: params.durationMode,
      workDir,
      onProgress: (stage, progress) => {
        jobStore.update(jobId, { status: "running", stage, progress });
      },
    });

    jobStore.update(jobId, {
      status: "running",
      stage: "Post-processing: upscaling to 720p, adding Rudolph outro & Christmas BGM...",
      progress: 88,
    });

    const mastered = await masterVideo(rawVideoPath, finalPath, {
      addOutro: config.postprocess.enableOutro,
      addBgm: config.postprocess.enableBgm,
    });

    jobStore.update(jobId, {
      status: "completed",
      stage: "Ready! Santa's video has arrived from the North Pole.",
      progress: 100,
      videoUrl: `/media/${finalFileName}`,
      durationSec: Number(mastered.durationSec.toFixed(1)),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Video generation failed";
    console.error(`[job ${jobId}] failed:`, err);
    jobStore.update(jobId, {
      status: "failed",
      stage: "Generation failed",
      error: message,
    });
  }
}

app.post("/api/videos", (req, res) => {
  const parsed = GenerateVideoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid video request", details: parsed.error.flatten() });
    return;
  }

  const provider = getVideoProvider();
  const job = jobStore.create({
    childName: parsed.data.childName,
    durationMode: parsed.data.durationMode,
    provider: provider.displayName,
  });

  // Fire-and-forget async pipeline; frontend tracks via SSE / polling
  void runVideoJob(job.id, parsed.data);

  res.status(202).json({ job });
});

app.get("/api/jobs/:id", (req, res) => {
  const job = jobStore.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }
  res.json({ job });
});

app.get("/api/jobs/:id/events", (req, res) => {
  const job = jobStore.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: "Job not found" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (payload: VideoJob) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    if (payload.status === "completed" || payload.status === "failed") {
      cleanup();
      res.end();
    }
  };

  const onUpdate = (updated: VideoJob) => send(updated);
  const heartbeat = setInterval(() => {
    res.write(": ping\n\n");
  }, 15_000);

  const cleanup = () => {
    clearInterval(heartbeat);
    jobStore.off(`job:${job.id}`, onUpdate);
  };

  req.on("close", cleanup);
  jobStore.on(`job:${job.id}`, onUpdate);

  // Immediately push current state
  send(job);
});

app.listen(config.port, () => {
  const provider = getVideoProvider();
  console.log(`Santa Server listening on http://localhost:${config.port}`);
  console.log(`  LLM:   ${config.llm.provider} / ${config.llm.model}`);
  console.log(`  Video: ${provider.displayName}`);
  console.log(`  Media: ${config.mediaOutDir}`);
});
