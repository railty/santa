import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { config, type QueueTargetProvider } from "../config.js";
import { getVideoProviderSettings } from "../jobs/supabaseQueue.js";
import { getVideoProvider } from "../providers/index.js";
import { supabaseAdmin } from "../services/supabase.js";
import { startSupabaseWorkerLoop } from "./processJob.js";

function parseArgs(argv: string[]) {
  let providerFilter: QueueTargetProvider[] | undefined;
  let workerId: string | undefined;
  let pollIntervalMs: number | undefined;
  let once = false;
  let drain = false;
  let cloudMode = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--once") {
      once = true;
    } else if (arg === "--drain") {
      drain = true;
    } else if (arg === "--cloud") {
      cloudMode = true;
    } else if (arg === "--provider" && argv[i + 1]) {
      const val = argv[++i].toLowerCase();
      if (val === "comfyui") providerFilter = ["any", "comfyui"];
      else if (val === "minimax" || val === "metaso") providerFilter = ["any", "minimax"];
      else if (val === "replicate") providerFilter = ["any", "replicate"];
      else if (val === "any") providerFilter = ["any", "minimax", "comfyui", "replicate"];
    } else if (arg === "--worker-id" && argv[i + 1]) {
      workerId = argv[++i];
    } else if (arg === "--poll" && argv[i + 1]) {
      const ms = Number(argv[++i]);
      if (Number.isFinite(ms) && ms >= 1000) pollIntervalMs = ms;
    }
  }

  return { providerFilter, workerId, pollIntervalMs, once, drain, cloudMode };
}

async function runPreflightChecks(cloudMode: boolean): Promise<boolean> {
  let ok = true;

  console.log("==========================================================");
  console.log(
    cloudMode
      ? "  Santa's Video Workshop — Cloud Video Worker (Supabase-Routed)"
      : "  Santa's Video Workshop — Standalone Local Worker (Option B)",
  );
  console.log("==========================================================");

  // 1. Supabase connectivity
  if (!config.supabase.enabled || !supabaseAdmin) {
    console.error("  [FAIL] Supabase: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
    ok = false;
  } else {
    const { error } = await supabaseAdmin.from("santa_video_jobs").select("id").limit(1);
    if (error) {
      console.error(`  [FAIL] Supabase: ${error.message}`);
      ok = false;
    } else {
      console.log(`  [OK]   Supabase: connected (${config.supabase.url})`);
    }
  }

  // 2. Video provider check
  if (cloudMode) {
    const settings = await getVideoProviderSettings();
    const enabledList: string[] = [];
    if (settings.cloudReplicateEnabled) enabledList.push("replicate");
    if (settings.cloudMinimaxEnabled) enabledList.push("minimax");

    if (enabledList.length === 0) {
      console.log(
        "  [INFO] Cloud routing: OFF (both Replicate & MiniMax unchecked — local ComfyUI queue mode)",
      );
    } else {
      console.log(`  [OK]   Cloud routing: [${enabledList.join(" -> ")}]`);
      if (settings.cloudReplicateEnabled) {
        console.log(
          `  [${config.video.replicate.apiToken ? "OK" : "WARN"}]   Replicate API token: ${config.video.replicate.apiToken ? "configured" : "MISSING"}`,
        );
      }
      if (settings.cloudMinimaxEnabled) {
        console.log(
          `  [${config.video.minimax.apiKey ? "OK" : "WARN"}]   MiniMax API key: ${config.video.minimax.apiKey ? "configured" : "MISSING"}`,
        );
      }
    }
  } else {
    const provider = getVideoProvider();
    if (provider.name === "comfyui") {
      try {
        const res = await fetch(`${config.video.comfyui.url}/system_stats`, {
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          console.log(`  [OK]   ComfyUI: reachable at ${config.video.comfyui.url} (mode: ${config.video.comfyui.mode})`);
        } else {
          console.warn(`  [WARN] ComfyUI: HTTP ${res.status} at ${config.video.comfyui.url} (start ComfyUI before jobs arrive)`);
        }
      } catch {
        console.warn(`  [WARN] ComfyUI: not reachable at ${config.video.comfyui.url} yet (will fail jobs until started)`);
      }
    } else if (provider.name === "minimax") {
      console.log(
        `  [${config.video.minimax.apiKey ? "OK" : "FAIL"}]   Video: ${provider.displayName}`,
      );
      if (!config.video.minimax.apiKey) ok = false;
    } else {
      console.log(
        `  [${config.video.replicate.apiToken ? "OK" : "FAIL"}]   Video: ${provider.displayName}`,
      );
      if (!config.video.replicate.apiToken) ok = false;
    }
  }

  // 3. ffmpeg check
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    console.log("  [OK]   ffmpeg: available in PATH");
  } catch {
    console.error("  [FAIL] ffmpeg: not found in PATH");
    ok = false;
  }

  // 4. Cloudflare R2 check
  if (config.r2.enabled) {
    console.log(
      `  [OK]   Cloudflare R2: bucket "${config.r2.bucket}" (${config.r2.publicBaseUrl || "presigned URLs"})`,
    );
  } else {
    console.warn("  [WARN] Cloudflare R2: disabled (videos will stay in local /media)");
  }

  // 5. doggy.email check
  if (config.email.enabled) {
    console.log(`  [OK]   Email: doggy.email (${config.email.username})`);
  } else {
    console.warn("  [WARN] Email: disabled (DOGGY_EMAIL_* not set)");
  }

  console.log("==========================================================");
  return ok;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const healthy = await runPreflightChecks(args.cloudMode);
  if (!healthy) {
    console.error("[worker] Pre-flight checks failed. Fix the [FAIL] items above and retry.");
    process.exit(1);
  }

  fs.mkdirSync(config.mediaOutDir, { recursive: true });

  const handle = startSupabaseWorkerLoop({
    workerId: args.workerId,
    providers: args.providerFilter,
    cloudMode: args.cloudMode,
    pollIntervalMs: args.pollIntervalMs,
    once: args.once,
    drain: args.drain,
    onIdleExit: () => process.exit(0),
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) {
      console.log("\n[worker] Force exiting now.");
      process.exit(1);
    }
    shuttingDown = true;
    if (handle.isBusy()) {
      console.log(
        "\n[worker] Shutdown requested — finishing current video render (press Ctrl+C again to force exit)...",
      );
    } else {
      console.log("\n[worker] Shutting down cleanly...");
    }
    void handle.stop().then(() => process.exit(0));
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

void main();
