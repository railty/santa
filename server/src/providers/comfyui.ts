import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { runFfmpeg } from "../postprocess/ffmpeg.js";
import { loadPrompt } from "../prompts.js";
import {
  getSantaScene,
  resolveSceneCameoPath,
  resolveScenePortraitPath,
  type SantaSceneSpec,
} from "../scenes.js";
import type { VideoGenerationInput, VideoGenerationResult, VideoProvider } from "./types.js";

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "kid";
}

async function checkComfyServer(): Promise<boolean> {
  try {
    const res = await fetch(`${config.video.comfyui.url}/system_stats`, {
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureComfyInputs(
  scene: SantaSceneSpec,
): Promise<{ portraitFilename: string; cameoFilename: string | null }> {
  const portraitFilename = `santa_scene_${scene.id}.png`;
  const portraitDst = path.join(config.video.comfyui.inputDir, portraitFilename);
  const refVidDst = path.join(config.video.comfyui.inputDir, "santa_ref_6s.mp4");

  fs.mkdirSync(config.video.comfyui.inputDir, { recursive: true });

  const portraitSrc = resolveScenePortraitPath(scene);
  if (!fs.existsSync(portraitSrc)) {
    throw new Error(`Missing Santa portrait reference for scene "${scene.id}": ${portraitSrc}`);
  }
  if (!fs.existsSync(portraitDst)) {
    if (portraitSrc.toLowerCase().endsWith(".png")) {
      fs.copyFileSync(portraitSrc, portraitDst);
    } else {
      await runFfmpeg(["-i", portraitSrc, portraitDst]);
    }
  }

  let cameoFilename: string | null = null;
  const cameoSrc = resolveSceneCameoPath(scene);
  if (cameoSrc && fs.existsSync(cameoSrc)) {
    const ext = path.extname(cameoSrc) || ".jpg";
    const fname = `santa_cameo_${scene.cameo.character}${ext}`;
    const cameoDst = path.join(config.video.comfyui.inputDir, fname);
    if (!fs.existsSync(cameoDst)) {
      fs.copyFileSync(cameoSrc, cameoDst);
    }
    cameoFilename = fname;
  }

  if (!fs.existsSync(refVidDst)) {
    const src = config.assets.santaRefVideoPath;
    if (!fs.existsSync(src)) {
      throw new Error(`Missing Santa speaking reference clip: ${src}`);
    }
    await runFfmpeg([
      "-ss",
      "0",
      "-t",
      "6",
      "-i",
      src,
      "-r",
      "24",
      "-c:v",
      "libx264",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-b:a",
      "192k",
      refVidDst,
    ]);
  }

  return { portraitFilename, cameoFilename };
}

function buildComfyWorkflow(
  slug: string,
  lines: string[],
  durationMode: "15s" | "30s",
  scene: SantaSceneSpec,
  portraitFilename: string,
  cameoFilename: string | null,
): Record<string, unknown> {
  const mode = config.video.comfyui.mode;
  const resolution = mode === "draft" ? "360P" : "480P";
  const steps = mode === "draft" ? 4 : 6;
  const baseSeed = config.video.comfyui.seed;
  const prefixRaw = `video/santa_${slug}_${mode}_raw`;
  const prefixOut = `video/santa_${slug}_${mode}_loud`;

  // Normalize segments: 2 segments (7s, 8s) for 15s mode; 4 segments (7s, 8s, 8s, 7s) for 30s mode
  const targetSegments =
    durationMode === "15s"
      ? [
          { text: lines[0] || "Ho, ho, ho! Merry Christmas!", seconds: 7.0 },
          {
            text: lines.slice(1).join(" ") || "Get plenty of sleep on Christmas Eve! Ho, ho, ho!",
            seconds: 8.0,
          },
        ]
      : [
          { text: lines[0] || "Ho, ho, ho! Merry Christmas!", seconds: 7.0 },
          { text: lines[1] || "I just checked my Nice List and your name is right at the top!", seconds: 8.0 },
          { text: lines[2] || "Santa and all the elves are so proud of you this year!", seconds: 8.0 },
          {
            text: lines.slice(3).join(" ") || "Get plenty of sleep on Christmas Eve—Merry Christmas! Ho, ho, ho!",
            seconds: 7.0,
          },
        ];

  const workflow: Record<string, unknown> = {
    "1": {
      class_type: "AICG3D_H3Loader",
      _meta: { title: "Load MiniMax H3 Models & 4-Step Turbo LoRA" },
      inputs: {
        fl2va_model: "none",
        ref2va_model: "minimax_h3_ref2va_pruned_int8_convrot.safetensors",
        text_encoder: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
        video_vae: "minimax_h3_video_vae_int8_convrot.safetensors",
        audio_vae: "minimax_h3_audio_vae_fp32.safetensors",
        lora_1: "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors",
        lora_1_strength: 1.0,
        lora_2: "none",
        lora_2_strength: 1.0,
        lora_3: "none",
        lora_3_strength: 1.0,
        lora_4: "none",
        lora_4_strength: 1.0,
        non_h3_policy: "自动回落",
        lora_5: "none",
        lora_5_strength: 1.0,
        lora_6: "none",
        lora_6_strength: 1.0,
        lora_7: "none",
        lora_7_strength: 1.0,
        lora_8: "none",
        lora_8_strength: 1.0,
        lora_9: "none",
        lora_9_strength: 1.0,
        "注意力加速(Sage)": "自动（Sage 优先）",
      },
    },
    "2": {
      class_type: "AICG3D_H3SequenceGlobal",
      _meta: { title: `Sequence Global Config (${resolution} 9:16, ${steps} Steps, 16GB VRAM)` },
      inputs: {
        h3_bundle: ["1", 0],
        resolution,
        aspect_ratio: "9:16",
        fps: 24.0,
        handoff_frames: 5,
        handoff_mode: "尾帧续写（latent）",
        ref_image_size: "match",
        sampler_name: "er_sde",
        scheduler: "beta",
        steps,
        denoise: 1.0,
        vram_policy: "释放缓存",
        sample_preview: "关",
        preview_interval: 1,
        prompt_optimizer_settings: false,
        audio_mode: "生成音频",
        vram_tier: "16G",
        exposure_lock: "跨段曝光锁定",
        keep_full: true,
        segment_output_directory: "",
        segment_cleanup_policy: "保留分段视频",
      },
    },
    "3": {
      class_type: "AICG3D_H3MediaLoader",
      _meta: { title: "Load Santa Portrait, Mrs. Claus & 6s Speaking Reference" },
      inputs: {
        media_state: JSON.stringify({
          images: cameoFilename
            ? [{ filename: portraitFilename }, { filename: cameoFilename }]
            : [{ filename: portraitFilename }],
          audios: [],
          videos: [{ filename: "santa_ref_6s.mp4" }],
        }),
        "视频解码长边": 512,
      },
    },
  };

  let prevNodeId: string | null = null;
  let nextId = 4;
  // Place scene cameo in Segment 2 (of 2) for 15s mode, or Segment 3 (of 4, ~15-23s) for 30s mode
  const cameoSegIdx = durationMode === "15s" ? 1 : 2;

  for (let i = 0; i < targetSegments.length; i++) {
    const seg = targetSegments[i];
    const nodeId = String(nextId++);
    const isFirst = i === 0;
    const isLast = i === targetSegments.length - 1;
    const cameoBeat = cameoFilename && i === cameoSegIdx ? `${scene.cameo.beatComfy} ` : "";

    const prompt = isFirst
      ? loadPrompt(
          "minimax-comfy-seg1.md",
          {
            cameraAndRoom: scene.setting.cameraAndRoom,
            spokenText: seg.text,
            ambient: scene.setting.ambient,
          },
          { singleLine: true },
        )
      : loadPrompt(
          "minimax-comfy-seg-cont.md",
          {
            comfyRoomShort: scene.setting.comfyRoomShort,
            endingAction: isLast
              ? "warm chuckle and friendly wave at the end with accurate lip-sync"
              : "smooth natural gestures and accurate lip-sync",
            cameoBeat,
            speechVerb: isLast ? "finishes" : "says",
            spokenText: seg.text,
            ambientEnding: isLast ? scene.setting.ambientEnding : scene.setting.ambient,
          },
          { singleLine: true },
        );

    const inputs: Record<string, unknown> = {
      sequence_config: ["2", 0],
      media: ["3", 0],
      prompt,
      seconds: seg.seconds,
      seed: baseSeed + i,
      guide_frame_idx: 0,
    };
    if (prevNodeId) {
      inputs.previous_segment = [prevNodeId, 0];
    }

    workflow[nodeId] = {
      class_type: "AICG3D_H3SequenceSegment",
      _meta: { title: `Segment ${i + 1} (${seg.seconds}s)` },
      inputs,
    };
    prevNodeId = nodeId;
  }

  const combineId = String(nextId++);
  const extractId = String(nextId++);
  const boostId = String(nextId++);
  const muxId = String(nextId++);
  const saveId = "99";

  workflow[combineId] = {
    class_type: "AICG3D_H3SequenceCombine",
    _meta: { title: "Combine Segments" },
    inputs: { final_segment: [prevNodeId!, 0], filename_prefix: prefixRaw },
  };
  workflow[extractId] = {
    class_type: "GetVideoComponents",
    _meta: { title: "Extract Video Frames and Audio" },
    inputs: { video: [combineId, 0] },
  };
  workflow[boostId] = {
    class_type: "AudioAdjustVolume",
    _meta: { title: "Boost Audio Volume (+8 dB)" },
    inputs: { audio: [extractId, 1], volume: 8 },
  };
  workflow[muxId] = {
    class_type: "CreateVideo",
    _meta: { title: "Mux Video with Louder Audio" },
    inputs: {
      images: [extractId, 0],
      fps: 24.0,
      audio: [boostId, 0],
      bit_depth: "auto",
      color_space: "sRGB",
      chroma_subsampling: "auto",
      codec: "h264",
    },
  };
  workflow[saveId] = {
    class_type: "SaveVideo",
    _meta: { title: `Save Local ${resolution} MP4` },
    inputs: {
      video: [muxId, 0],
      filename_prefix: prefixOut,
      format: "auto",
      "format.codec": "auto",
    },
  };

  return workflow;
}

export class ComfyUIVideoProvider implements VideoProvider {
  readonly name = "comfyui";
  readonly displayName = `Local ComfyUI (${config.video.comfyui.mode})`;

  async generate(input: VideoGenerationInput): Promise<VideoGenerationResult> {
    input.onProgress("Checking local ComfyUI server...", 10);
    const healthy = await checkComfyServer();
    if (!healthy) {
      throw new Error(
        `Local ComfyUI is not reachable at ${config.video.comfyui.url}. Start ComfyUI Portable first or set VIDEO_PROVIDER=replicate in .env.`,
      );
    }

    const scene = getSantaScene(input.sceneId);
    input.onProgress(`Preparing ${scene.shortLabel} references for ComfyUI...`, 15);
    const { portraitFilename, cameoFilename } = await ensureComfyInputs(scene);

    const slug = slugify(input.childName);
    const workflow = buildComfyWorkflow(
      slug,
      input.lines,
      input.durationMode,
      scene,
      portraitFilename,
      cameoFilename,
    );

    input.onProgress("Submitting MiniMax H3 workflow to local ComfyUI...", 20);
    const submitRes = await fetch(`${config.video.comfyui.url}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow }),
    });
    if (!submitRes.ok) {
      const errText = await submitRes.text();
      throw new Error(`ComfyUI /prompt failed (${submitRes.status}): ${errText}`);
    }
    const { prompt_id: promptId } = (await submitRes.json()) as { prompt_id: string };

    const t0 = Date.now();
    // Poll ComfyUI history every 10 seconds
    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 10_000));
      const elapsedSec = Math.round((Date.now() - t0) / 1000);
      // Estimate progress smoothly between 22% and 82%
      const estTotalSec = config.video.comfyui.mode === "draft" ? 720 : 1500;
      const pct = Math.min(82, 22 + Math.round((elapsedSec / estTotalSec) * 60));
      input.onProgress(`Rendering locally on ComfyUI (${elapsedSec}s elapsed)...`, pct);

      const histRes = await fetch(`${config.video.comfyui.url}/history/${promptId}`);
      if (!histRes.ok) continue;
      const hist = (await histRes.json()) as Record<string, any>;
      if (promptId in hist) {
        const entry = hist[promptId];
        const statusStr = entry?.status?.status_str;
        if (statusStr !== "success") {
          throw new Error(`ComfyUI render failed: ${JSON.stringify(entry?.status)}`);
        }
        const outItems = entry?.outputs?.["99"]?.images ?? [];
        if (!outItems.length) {
          throw new Error("ComfyUI finished but returned no output video on node 99.");
        }
        const fname = outItems[0].filename as string;
        const sub = (outItems[0].subfolder as string) || "";
        const rawVideoPath = path.join(config.video.comfyui.outputDir, sub, fname);
        return { rawVideoPath };
      }
    }
  }
}
