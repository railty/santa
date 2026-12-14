# Architecture Note: Digital Human ("数字人") vs. MiniMax H3

**Date:** 2026-12-13  
**Status:** Experiment completed — **keeping MiniMax H3** as the primary video generation pipeline.

---

## 1. Background & Question

While building Santa's Video Workshop, we evaluated whether a **"数字人" (Digital Human / Talking-Head Avatar)** pipeline — taking an existing character video or portrait plus new text/audio to generate a new talking video — would be faster, cheaper, or higher quality than our current **MiniMax H3** joint audio-video diffusion pipeline.

---

## 2. How the Approaches Compare

### Current Pipeline: Joint Audio-Video Diffusion (`MiniMax H3`)
- **Single-stage generation:** Given a reference portrait, voice reference, and text prompt, one multimodal diffusion model generates **all video pixels (face, beard, hands, fireplace, lighting) and synchronized speech simultaneously**.
- **Strengths:** Natural script-aware acting (waving, chuckling, leaning in), living background (crackling fire), strong beard/mustache realism, low Replicate API cost (`h3-lite`), and a \$0 local ComfyUI path.

### Alternative: Two-Stage Digital Human ("数字人")
Splits generation into **Stage 1: TTS / Voice Cloning** (e.g., local VoxCPM2, ElevenLabs, MiniMax Speech) + **Stage 2: Audio-Driven Video**, which comes in two main flavors:

1. **Flavor A — Video-to-Video Lip-Sync (Mouth Inpainting)** *(e.g., `sync/lipsync-2`, MuseTalk, LatentSync)*
   - Reuses a pre-recorded/pre-generated base video and only repaints the mouth/jaw region to match the new audio.
   - Keeps 100% consistent background, outfit, and resolution, but body/hand gestures repeat identically across every video and thick Santa beards/mustaches are a known weak spot.
2. **Flavor B — Photo + Audio-Driven Diffusion** *(e.g., `bytedance/omni-human`, HeyGen Avatar IV, Wan-S2V)*
   - Takes a single portrait + audio and synthesizes head motion, blinking, facial expressions, and lip-sync from scratch.

---

## 3. Proof-of-Concept & Benchmark Results

We ran controlled tests in `media/poc_digital_human/` (gitignored) using the **exact same 4-line Alvin script**, **Santa portrait**, **voice reference**, **Rudolph outro**, and **Christmas celesta BGM** as our previous MiniMax H3 Alvin video.

### Stage 1: Local Voice Cloning (VoxCPM2 on RTX 4060 Ti 16 GB)
- Cloned `assets/santa_voice_ref.mp3` at `48 kHz` for **\$0**.
- Generated two segments to stay inside OmniHuman's optimal ≤15s window:
  - Part 1: `12.96s`
  - Part 2: `12.16s`
  - Combined local TTS generation time: **83s** (~1.4 min).

### Stage 2: Video Generation Benchmark

| Pipeline | Model | Output Duration | Render Time | Replicate Rate | Est. API Cost (25–30s) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Current (API)** | `minimax/h3-lite` (`480P` / `768P`) | 30s (2 × 15s) | ~2–4 min | \$0.025/s (`480P`) / \$0.04/s (`768P`) | **\$0.75** (`480P`) / **\$1.20** (`768P`) |
| **Current (API)** | `minimax/h3` (`768P`) | 30s (2 × 15s) | ~3–5 min | \$0.08/s | **\$2.40** |
| **Current (Local)** | ComfyUI `MiniMax H3` | 30s (4 segments) | ~12–25 min | Local RTX 4060 Ti | **\$0.00** |
| **POC Flavor A** | VoxCPM2 + `sync/lipsync-2` | 7.68s test | 86.6s (for 7.68s) | Per-second API | Low–Medium |
| **POC Flavor B** | VoxCPM2 + `bytedance/omni-human` | 25.56s (13.20s + 12.36s) | **~7.5 min total** (83s TTS + 198s P1 + 167s P2) | **\$0.14/s** | **~\$3.58** (3×–5× pricier than `h3-lite`) |

### Qualitative Findings
- **Quality:** OmniHuman (Flavor B) did **not** beat our existing MiniMax H3 Alvin video. Because it only conditions on a still portrait + audio (no text prompt for actions/environment), Santa's acting felt less dynamic and the cozy cabin/fireplace background remained mostly static.
- **Why cost & time were higher:** OmniHuman is itself a full-frame video diffusion model (not a lightweight mouth-inpainting lip-syncer) billed at **\$0.14/s** on Replicate, whereas `minimax/h3-lite` is a newer, distilled joint A/V model at **\$0.025–\$0.04/s**.
- **Voice control win:** The one clear advantage of the two-stage approach was **pre-render audio control** — with local VoxCPM2, we could verify exact pronunciation of `"Alvin"` and pacing in seconds before spending any money on video rendering.

---

## 4. Decision

**Keep MiniMax H3 (`minimax/h3-*` on Replicate + local ComfyUI)** as our primary video engine. For a cinematic Santa greeting with a thick beard, warm fireplace ambiance, and expressive gestures, MiniMax H3 delivers better visual quality, lower API cost, faster Replicate turnaround, and a \$0 local option.

---

## 5. Future Improvements to Explore

1. **Better Voice Reference Crafting with Local VoxCPM2**
   - Use local VoxCPM2 (`\$0`, 48 kHz) to audition and craft cleaner, warmer, or multilingual (English + Chinese) Santa voice reference clips (`assets/santa_voice_ref.mp3`) to improve MiniMax H3's voice consistency and accent accuracy.
2. **Hybrid Tiering (If Scaling to High Volume / Instant Previews)**
   - If we ever need **sub-30-second, near-\$0** generation for free previews or high-volume orders, revisit **self-hosted Flavor A** (e.g., **MuseTalk** or **LatentSync** running locally on GPU) over a few pre-rendered MiniMax H3 master templates — keeping MiniMax H3 for the premium/full-acting tier.
3. **Track Next-Gen Open-Source Audio-Driven Video Models**
   - Monitor quantized 16 GB VRAM open-source models (e.g., **Wan-S2V** or future open-weights successors) that combine TTS-first pronunciation control with full-scene cinematic motion at \$0 local cost.
4. **Dual-Format Preview Support**
   - Keep `MP4 (H.264 + AAC)` for phone/web sharing, and optionally generate `WebM (VP9 + Opus)` when previewing locally in Electron/IDE video viewers that lack licensed AAC decoders.
