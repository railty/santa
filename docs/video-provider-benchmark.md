# Video Generation Provider Benchmark & Architecture Decision

**Date:** 2026-12-13  
**Test Case:** Full 30-second personalized vertical (9:16) Santa video ("Alvin" 4-line script with Santa portrait, Mrs. Claus cameo, and 6s voice reference, mastered to 720×1280 with Rudolph outro + Christmas BGM).

---

## 1. Benchmark Results (Same 30s Script)

| Provider | Model / Config | End-to-End Time | Actual Cost (30s) | Quality Rating | Notes |
| --- | --- | --- | --- | --- | --- |
| **Replicate Cloud** (`replicate.ts`) | `minimax/h3-lite` @ `480P` (2 × 15s clips) | **~4m 36s** (276s) | **\$0.38** (2 × \$0.19) | **7 / 10** | Best speed-to-cost ratio; fast, reliable, strong production default |
| **MiniMax Official API** (`minimax.ts`) | `MiniMax-H3` @ `480P` (2 × 15s clips) | **~17m 45s** (1065s) | **\$1.14** | **8 / 10** | Highest visual/acting quality; full H3 model; also supports `MiniMax-H3-Lite` / `Highspeed` and compatible relays (e.g. `metaso.cn/api/minimax`) |
| **Local ComfyUI** (`comfyui.ts`) | Local RTX 4060 Ti 16 GB (`draft` 360P, INT8 DiT + 4-step Turbo LoRA, 4 chained segments) | **~13m 26s** (806s) | **\$0.00** | **5 / 10** | Good for \$0 dev/evaluation, but noticeably weaker lip-sync, acting, and visual coherence |

---

## 2. Evaluation of Alternative Local Inference Engines (`sfumato-ai/tela`)

We also evaluated [`sfumato-ai/tela`](https://github.com/sfumato-ai/tela), a bare-metal C++20/CUDA inference engine for MiniMax-H3 that claims faster execution and lower VRAM overhead than ComfyUI:

* **Workflow compatibility:** `tela` does not execute ComfyUI node-graph JSON workflows; migrating would require writing and maintaining a separate provider (`tela.ts`) plus downloading an Ada-compatible (`sm_89`) INT4/INT8 Qwen3-VL text encoder (since `nvfp4` is Blackwell-only in `tela`).
* **Root bottleneck is model intelligence, not runtime speed:** Even if `tela` cut local render time in half, it still runs the **exact same open-weight quantized MiniMax-H3 + distilled 4-step Turbo LoRA** that scored **5 / 10** in our side-by-side test. Faster inference does not fix the quality gap between the local LoRA/quantized weights and the full cloud-hosted MiniMax-H3 models.
* **Stability & maintenance:** `tela` is pre-`v1.0.0` beta software; investing engineering time into another local GPU engine adds maintenance burden without solving production quality.

---

## 3. Conclusion & Production Strategy

1. **Cloud API is the way to go for production.**
   * **Primary / cost-effective production tier:** **Replicate (`minimax/h3-lite`)** at **\$0.38 per 30s video** and **~4.5 minutes** turnaround (7/10 quality).
   * **Premium quality / baseline API tier:** **MiniMax Official v2 API (`minimax.ts`)** at **\$1.14 per 30s video** (8/10 quality). Because `minimax.ts` uses the standard MiniMax v2 REST schema with a configurable `MINIMAX_API_BASE_URL`, it also works out of the box with MiniMax-v2 relays (such as `https://metaso.cn/api/minimax`) if lower-cost full-H3 routing is desired later.
2. **Do not invest further in `tela` or other local inference engines.**
   * Local quantized + LoRA MiniMax-H3 weights are not smart enough for production quality.
   * Keep the existing local **ComfyUI** provider (`comfyui.ts`) as-is strictly for **\$0 local development, pipeline testing, and evaluation**.

---

## 4. Provider Architecture Implemented

Cloud providers now share common 15s/30s prompt planning, reference preparation, and FFmpeg clip-stitching logic:

* `server/src/providers/minimaxShared.ts` — Shared 15s/30s clip planner, reference prep, and clip stitching.
* `server/src/providers/minimax.ts` — Official MiniMax v2 REST provider (`POST /v2/video_generation`, `GET /v2/query/video_generation/{task_id}`, `POST /v1/files/upload` with `purpose=video_generation_input` and automatic R2 fallback).
* `server/src/providers/replicate.ts` — Replicate SDK provider reusing `minimaxShared.ts`.
* `server/src/providers/comfyui.ts` — Local ComfyUI provider retained for dev/evaluation.
