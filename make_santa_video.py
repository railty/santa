#!/usr/bin/env python3
"""
Local Personalized Santa Video Factory (Zero API Cost)
------------------------------------------------------
Generates a personalized vertical (9:16) Santa Claus video for any child using
local ComfyUI (MiniMax H3 on RTX 4060 Ti 16 GB), then optionally stitches the
reusable 720p Rudolph & Elves window outro, mixes Christmas BGM, and exports a
phone-ready 720x1280 H.264 MP4.

Examples:
  # Fast 360P draft preview (~12 min, $0)
  python make_santa_video.py --name "Alvin" --facts "you've been such a good boy this year" "you take such wonderful care of your little sister" "you speak good Chinese too, and I'm learning it myself" --mode draft

  # Full 480P 6-step final upscaled to 720x1280 + Rudolph outro + BGM (~25 min, $0)
  python make_santa_video.py --name "Mia" --facts "you've been so kind and helpful this year" "you love drawing and reading books" "you always share with your friends" --mode final

  # Custom exact 4 spoken lines (7s, 8s, 8s, 7s)
  python make_santa_video.py --name "Leo" --lines \
    "Ho, ho, ho! Merry Christmas, Leo! It's Santa Claus calling from the North Pole!" \
    "I just checked my Nice List, and your name is shining right at the top!" \
    "My elves told me you're an awesome soccer player and a super kind friend!" \
    "Get plenty of sleep on Christmas Eve—see you soon! Ho, ho, ho!" \
    --mode draft
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
COMFY_ROOT = Path(r"E:\ComfyUI_windows_portable\ComfyUI")
COMFY_INPUT_DIR = COMFY_ROOT / "input"
COMFY_OUTPUT_DIR = COMFY_ROOT / "output"
COMFY_WORKFLOWS_DIR = COMFY_ROOT / "user" / "default" / "workflows"
COMFY_URL = "http://127.0.0.1:8188"

OUTRO_CLIP = BASE_DIR / "assets" / "rudolph_elves_outro_720p.mp4"
BGM_FILE = BASE_DIR / "media" / "bgm_christmas.wav"
MEDIA_OUT_DIR = BASE_DIR / "media" / "kids"
SANTA_VOICE_REF = BASE_DIR / "assets" / "santa_voice_ref.mp3"

REPLICATE_MODELS = {
    "h3-lite": {
        "slug": "minimax/h3-lite",
        "resolutions": ("480P", "768P"),
        "default_resolution": "480P",
        "rates": {"480P": 0.025, "768P": 0.04},
    },
    "h3-highspeed": {
        "slug": "minimax/h3-highspeed",
        "resolutions": ("768P",),
        "default_resolution": "768P",
        "rates": {"768P": 0.06},
    },
    "h3": {
        "slug": "minimax/h3",
        "resolutions": ("768P", "2K"),
        "default_resolution": "768P",
        "rates": {"768P": 0.08, "2K": 0.13},
    },
}


def slugify(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", text.strip().lower()).strip("_")
    return s or "kid"


def check_comfy_server() -> bool:
    try:
        with urllib.request.urlopen(f"{COMFY_URL}/system_stats", timeout=3) as resp:
            return resp.status == 200
    except Exception:
        return False


def ensure_santa_inputs():
    portrait_dst = COMFY_INPUT_DIR / "santa_portrait.png"
    ref_vid_dst = COMFY_INPUT_DIR / "santa_ref_6s.mp4"
    if not portrait_dst.exists():
        src = BASE_DIR / "refs" / "theatrical" / "santa.jpg"
        if not src.exists():
            raise FileNotFoundError(f"Missing Santa portrait reference: {src}")
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), str(portrait_dst)],
            check=True,
        )
    if not ref_vid_dst.exists():
        src = BASE_DIR / "media" / "beat1_greeting.mp4"
        if not src.exists():
            raise FileNotFoundError(f"Missing Santa speaking reference clip: {src}")
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-ss", "0", "-t", "6", "-i", str(src),
                "-r", "24", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
                str(ref_vid_dst),
            ],
            check=True,
        )


def build_lines(name: str, facts: list[str] | None, custom_lines: list[str] | None) -> list[tuple[str, float]]:
    if custom_lines:
        if len(custom_lines) != 4:
            raise ValueError("--lines requires exactly 4 sentences (for 7s, 8s, 8s, 7s segments).")
        durations = [7.0, 8.0, 8.0, 7.0]
        return list(zip(custom_lines, durations))

    f = [x.strip().rstrip(".!") for x in (facts or []) if x.strip()]
    fact1 = f[0] if len(f) >= 1 else "you've been so kind and wonderful this year"
    fact2 = f[1] if len(f) >= 2 else "you've been helping your family and working so hard"
    fact3 = f[2] if len(f) >= 3 else "you've been learning so many amazing new things"

    seg1 = f"Ho, ho, ho! Merry Christmas, {name}! It's Santa Claus calling from the North Pole!"
    seg2 = f"I just checked my Nice List, and your name is right at the top—{fact1}!"
    seg3 = f"My elves also told me {fact2}. Santa is so proud of you, {name}!"
    seg4 = f"And I heard {fact3}! Get plenty of sleep on Christmas Eve—Merry Christmas! Ho, ho, ho!"
    return [(seg1, 7.0), (seg2, 8.0), (seg3, 8.0), (seg4, 7.0)]


def build_workflow(slug: str, mode: str, lines: list[tuple[str, float]], base_seed: int) -> dict:
    resolution = "360P" if mode == "draft" else "480P"
    steps = 4 if mode == "draft" else 6
    prefix_raw = f"video/santa_{slug}_{mode}_raw"
    prefix_out = f"video/santa_{slug}_{mode}_loud"

    seg_prompts = [
        (
            "[Shot 1] Photorealistic live-action Christmas video matching <Picture 1> and <Video 1>. "
            "Locked steady tripod camera in Santa's cozy warm-lit timber cabin with crackling stone fireplace and glowing Christmas tree behind him. "
            "Santa Claus from <Picture 1> (lush white beard, gold spectacles, red velvet fur-trimmed suit) looks warmly into the camera with a joyful smile and precise lip-sync. "
            f"Speaking in a loud, clear, warm, jovial grandfatherly voice matching <Video 1>, he says: \"{lines[0][0]}\" Soft fireplace crackle in the background."
        ),
        (
            "[Shot 1 continued] Seamless uninterrupted continuation of the exact same locked camera shot of Santa Claus from <Picture 1> and <Video 1> "
            "seated in his cozy fireplace cabin, zero cuts, smooth natural gestures and accurate lip-sync. "
            f"Speaking in the exact same loud, clear, warm grandfatherly voice, Santa smiles proudly and says: \"{lines[1][0]}\" Soft fireplace crackle continues."
        ),
        (
            "[Shot 1 continued] Seamless uninterrupted continuation of the exact same locked camera shot of Santa Claus from <Picture 1> and <Video 1> "
            "seated in his cozy fireplace cabin, zero cuts, smooth natural gestures and accurate lip-sync. "
            f"Leaning slightly forward with a beaming smile in the exact same warm grandfatherly voice, Santa says: \"{lines[2][0]}\" Soft fireplace crackle continues."
        ),
        (
            "[Shot 1 continued] Seamless uninterrupted continuation of the exact same locked camera shot of Santa Claus from <Picture 1> and <Video 1> "
            "seated in his cozy fireplace cabin, zero cuts, warm chuckle and friendly wave at the end with accurate lip-sync. "
            f"Speaking in the exact same warm grandfatherly voice, Santa finishes: \"{lines[3][0]}\" Soft fireplace crackle and gentle chimes."
        ),
    ]

    return {
        "1": {
            "class_type": "AICG3D_H3Loader",
            "_meta": {"title": "Load MiniMax H3 Models & 4-Step Turbo LoRA"},
            "inputs": {
                "fl2va_model": "none",
                "ref2va_model": "minimax_h3_ref2va_pruned_int8_convrot.safetensors",
                "text_encoder": "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
                "video_vae": "minimax_h3_video_vae_int8_convrot.safetensors",
                "audio_vae": "minimax_h3_audio_vae_fp32.safetensors",
                "lora_1": "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors",
                "lora_1_strength": 1.0,
                "lora_2": "none", "lora_2_strength": 1.0,
                "lora_3": "none", "lora_3_strength": 1.0,
                "lora_4": "none", "lora_4_strength": 1.0,
                "non_h3_policy": "自动回落",
                "lora_5": "none", "lora_5_strength": 1.0,
                "lora_6": "none", "lora_6_strength": 1.0,
                "lora_7": "none", "lora_7_strength": 1.0,
                "lora_8": "none", "lora_8_strength": 1.0,
                "lora_9": "none", "lora_9_strength": 1.0,
                "注意力加速(Sage)": "自动（Sage 优先）",
            },
        },
        "2": {
            "class_type": "AICG3D_H3SequenceGlobal",
            "_meta": {"title": f"Sequence Global Config ({resolution} 9:16, {steps} Steps, 16GB VRAM)"},
            "inputs": {
                "h3_bundle": ["1", 0],
                "resolution": resolution,
                "aspect_ratio": "9:16",
                "fps": 24.0,
                "handoff_frames": 5,
                "handoff_mode": "尾帧续写（latent）",
                "ref_image_size": "match",
                "sampler_name": "er_sde",
                "scheduler": "beta",
                "steps": steps,
                "denoise": 1.0,
                "vram_policy": "释放缓存",
                "sample_preview": "关",
                "preview_interval": 1,
                "prompt_optimizer_settings": False,
                "audio_mode": "生成音频",
                "vram_tier": "16G",
                "exposure_lock": "跨段曝光锁定",
                "keep_full": True,
                "segment_output_directory": "",
                "segment_cleanup_policy": "保留分段视频",
            },
        },
        "3": {
            "class_type": "AICG3D_H3MediaLoader",
            "_meta": {"title": "Load Santa Portrait & 6s Speaking Reference"},
            "inputs": {
                "media_state": "{\"images\":[{\"filename\":\"santa_portrait.png\"}],\"audios\":[],\"videos\":[{\"filename\":\"santa_ref_6s.mp4\"}]}",
                "视频解码长边": 512,
            },
        },
        "4": {
            "class_type": "AICG3D_H3SequenceSegment",
            "_meta": {"title": "Segment 1: Greeting (7s)"},
            "inputs": {
                "sequence_config": ["2", 0],
                "media": ["3", 0],
                "prompt": seg_prompts[0],
                "seconds": lines[0][1],
                "seed": base_seed,
                "guide_frame_idx": 0,
            },
        },
        "5": {
            "class_type": "AICG3D_H3SequenceSegment",
            "_meta": {"title": "Segment 2: Nice List (8s)"},
            "inputs": {
                "sequence_config": ["2", 0],
                "previous_segment": ["4", 0],
                "media": ["3", 0],
                "prompt": seg_prompts[1],
                "seconds": lines[1][1],
                "seed": base_seed + 1,
                "guide_frame_idx": 0,
            },
        },
        "6": {
            "class_type": "AICG3D_H3SequenceSegment",
            "_meta": {"title": "Segment 3: Praise (8s)"},
            "inputs": {
                "sequence_config": ["2", 0],
                "previous_segment": ["5", 0],
                "media": ["3", 0],
                "prompt": seg_prompts[2],
                "seconds": lines[2][1],
                "seed": base_seed + 2,
                "guide_frame_idx": 0,
            },
        },
        "7": {
            "class_type": "AICG3D_H3SequenceSegment",
            "_meta": {"title": "Segment 4: Sign-Off (7s)"},
            "inputs": {
                "sequence_config": ["2", 0],
                "previous_segment": ["6", 0],
                "media": ["3", 0],
                "prompt": seg_prompts[3],
                "seconds": lines[3][1],
                "seed": base_seed + 3,
                "guide_frame_idx": 0,
            },
        },
        "8": {
            "class_type": "AICG3D_H3SequenceCombine",
            "_meta": {"title": "Combine All 4 Segments"},
            "inputs": {
                "final_segment": ["7", 0],
                "filename_prefix": prefix_raw,
            },
        },
        "9": {
            "class_type": "GetVideoComponents",
            "_meta": {"title": "Extract Video Frames and Audio"},
            "inputs": {"video": ["8", 0]},
        },
        "10": {
            "class_type": "AudioAdjustVolume",
            "_meta": {"title": "Boost Audio Volume (+8 dB)"},
            "inputs": {"audio": ["9", 1], "volume": 8},
        },
        "11": {
            "class_type": "CreateVideo",
            "_meta": {"title": "Mux Video with Louder Audio"},
            "inputs": {
                "images": ["9", 0],
                "fps": 24.0,
                "audio": ["10", 0],
                "bit_depth": "auto",
                "color_space": "sRGB",
                "chroma_subsampling": "auto",
                "codec": "h264",
            },
        },
        "12": {
            "class_type": "SaveVideo",
            "_meta": {"title": f"Save Local {resolution} MP4"},
            "inputs": {
                "video": ["11", 0],
                "filename_prefix": prefix_out,
                "format": "auto",
                "format.codec": "auto",
            },
        },
    }


def submit_and_wait(workflow: dict) -> Path:
    payload = json.dumps({"prompt": workflow}).encode("utf-8")
    req = urllib.request.Request(
        f"{COMFY_URL}/prompt",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    prompt_id = data["prompt_id"]
    print(f"Submitted to ComfyUI: prompt_id={prompt_id}")

    t0 = time.time()
    while True:
        time.sleep(15)
        with urllib.request.urlopen(f"{COMFY_URL}/history/{prompt_id}", timeout=10) as resp:
            hist = json.loads(resp.read().decode("utf-8"))
        if prompt_id in hist:
            entry = hist[prompt_id]
            status = entry.get("status", {}).get("status_str")
            elapsed = time.time() - t0
            print(f"ComfyUI finished: status={status} elapsed={elapsed:.1f}s")
            if status != "success":
                raise RuntimeError(f"ComfyUI job failed: {entry.get('status')}")
            out_items = entry.get("outputs", {}).get("12", {}).get("images", [])
            if not out_items:
                raise RuntimeError("No output video found on node 12")
            fname = out_items[0]["filename"]
            sub = out_items[0].get("subfolder", "")
            return COMFY_OUTPUT_DIR / sub / fname
        print(f"  still rendering... ({int(time.time() - t0)}s elapsed)", flush=True)


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def master_video(santa_mp4: Path, out_mp4: Path, add_outro: bool, add_bgm: bool):
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    santa_dur = probe_duration(santa_mp4)

    if add_outro and OUTRO_CLIP.exists():
        outro_dur = probe_duration(OUTRO_CLIP)
        xfade = 0.5
        offset = round(santa_dur - xfade, 3)
        total_dur = round(santa_dur + outro_dur - xfade, 3)
        fade_start = round(total_dur - 1.8, 3)

        inputs = ["-i", str(santa_mp4), "-i", str(OUTRO_CLIP)]
        v_chain = (
            "[0:v]scale=720:1280:flags=lanczos,unsharp=5:5:0.4:5:5:0.0,fps=24,format=yuv420p,settb=AVTB[v0];"
            "[1:v]scale=720:1280:flags=lanczos,fps=24,format=yuv420p,settb=AVTB[v1];"
            f"[v0][v1]xfade=transition=fade:duration={xfade}:offset={offset},fade=t=out:st={fade_start}:d=1.8[v];"
            "[0:a]aresample=48000,aformat=channel_layouts=stereo[a0];"
            "[1:a]aresample=48000,aformat=channel_layouts=stereo[a1];"
            f"[a0][a1]acrossfade=d={xfade}[voice]"
        )
        bgm_idx = 2
        swell_start = round(santa_dur - 0.5, 2)
    else:
        total_dur = round(santa_dur, 3)
        fade_start = round(total_dur - 1.5, 3)
        inputs = ["-i", str(santa_mp4)]
        v_chain = (
            f"[0:v]scale=720:1280:flags=lanczos,unsharp=5:5:0.4:5:5:0.0,fps=24,format=yuv420p,fade=t=out:st={fade_start}:d=1.5[v];"
            "[0:a]aresample=48000,aformat=channel_layouts=stereo[voice]"
        )
        bgm_idx = 1
        swell_start = round(total_dur - 3.0, 2)

    if add_bgm and BGM_FILE.exists():
        inputs += ["-i", str(BGM_FILE)]
        swell_end = round(swell_start + 2.0, 2)
        a_chain = (
            f";[{bgm_idx}:a]atrim=0:{total_dur},asetpts=PTS-STARTPTS,"
            f"volume='if(lt(t,{swell_start}),0.14,if(lt(t,{swell_end}),0.14+(t-{swell_start})*0.05,0.24))':eval=frame,"
            f"afade=t=in:st=0:d=1.0,afade=t=out:st={fade_start}:d=1.8[bgm];"
            f"[voice][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,afade=t=out:st={fade_start}:d=1.8[a]"
        )
    else:
        a_chain = f";[voice]afade=t=out:st={fade_start}:d=1.8[a]"

    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        *inputs,
        "-filter_complex", v_chain + a_chain,
        "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True)
    print(f"Mastered final MP4: {out_mp4} ({probe_duration(out_mp4):.2f}s, 720x1280)")


def load_env_file():
    env_path = BASE_DIR / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


def ensure_replicate_refs() -> tuple[Path, Path]:
    portrait_candidates = [
        BASE_DIR / "deploy" / "comfy_inputs" / "santa_portrait.png",
        COMFY_INPUT_DIR / "santa_portrait.png",
        BASE_DIR / "refs" / "theatrical" / "santa.jpg",
    ]
    portrait = next((p for p in portrait_candidates if p.exists()), None)
    if portrait is None:
        raise FileNotFoundError("Missing Santa portrait reference (checked deploy/comfy_inputs/santa_portrait.png and refs/theatrical/santa.jpg).")

    if not SANTA_VOICE_REF.exists():
        vid_candidates = [
            BASE_DIR / "deploy" / "comfy_inputs" / "santa_ref_6s.mp4",
            COMFY_INPUT_DIR / "santa_ref_6s.mp4",
            BASE_DIR / "media" / "beat1_greeting.mp4",
        ]
        src_vid = next((p for p in vid_candidates if p.exists()), None)
        if src_vid is None:
            raise FileNotFoundError("Missing Santa speaking reference clip to extract voice audio.")
        SANTA_VOICE_REF.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-ss", "0", "-t", "6", "-i", str(src_vid),
                "-vn", "-ar", "48000", "-ac", "1", "-b:a", "192k",
                str(SANTA_VOICE_REF),
            ],
            check=True,
        )
    return portrait, SANTA_VOICE_REF


def extract_last_frame(video_path: Path, out_png: Path) -> Path:
    dur = probe_duration(video_path)
    seek = max(0.0, dur - 0.12)
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            "-ss", f"{seek:.3f}", "-i", str(video_path),
            "-vframes", "1", str(out_png),
        ],
        check=True,
    )
    return out_png


def concat_replicate_clips(clip1: Path, clip2: Path, out_mp4: Path, xfade: float = 0.25) -> Path:
    dur1 = probe_duration(clip1)
    offset = max(0.1, round(dur1 - xfade, 3))
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(clip1), "-i", str(clip2),
        "-filter_complex",
        (
            "[0:v]fps=24,format=yuv420p,settb=AVTB[v0];"
            "[1:v]fps=24,format=yuv420p,settb=AVTB[v1];"
            f"[v0][v1]xfade=transition=fade:duration={xfade}:offset={offset}[v];"
            "[0:a]aresample=48000,aformat=channel_layouts=stereo[a0];"
            "[1:a]aresample=48000,aformat=channel_layouts=stereo[a1];"
            f"[a0][a1]acrossfade=d={xfade}[a]"
        ),
        "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True)
    return out_mp4


def build_replicate_clips(lines: list[tuple[str, float]], duration_mode: str) -> list[tuple[str, int]]:
    if duration_mode == "15s":
        combined = f"{lines[0][0]} {lines[1][0]} {lines[3][0]}"
        prompt = (
            "Photorealistic live-action Christmas video matching reference image 1 and reference audio 1. "
            "Locked steady tripod camera in Santa's cozy warm-lit timber cabin with crackling stone fireplace and glowing Christmas tree behind him. "
            "Santa Claus from reference image 1 (lush white beard, gold spectacles, red velvet fur-trimmed suit, holding Nice List scroll) "
            "looks warmly into the camera with a joyful smile, natural hand gestures, friendly wave at the end, and precise lip-sync. "
            f"Speaking in the loud, clear, warm, jovial grandfatherly voice from reference audio 1, he says: \"{combined}\" "
            "Soft fireplace crackle in the background."
        )
        return [(prompt, 15)]

    part1_text = f"{lines[0][0]} {lines[1][0]}"
    part2_text = f"{lines[2][0]} {lines[3][0]}"
    prompt1 = (
        "Photorealistic live-action Christmas video matching reference image 1 and reference audio 1. "
        "Locked steady tripod camera in Santa's cozy warm-lit timber cabin with crackling stone fireplace and glowing Christmas tree behind him. "
        "Santa Claus from reference image 1 (lush white beard, gold spectacles, red velvet fur-trimmed suit, holding Nice List scroll) "
        "looks warmly into the camera with a joyful smile, natural gestures, and precise lip-sync. "
        f"Speaking in the loud, clear, warm, jovial grandfatherly voice from reference audio 1, he says: \"{part1_text}\" "
        "Soft fireplace crackle in the background."
    )
    prompt2 = (
        "Seamless uninterrupted continuation of the exact same locked tripod camera shot of Santa Claus from reference image 1 and reference image 2, "
        "seated in the exact same cozy warm-lit fireplace cabin with zero scene change, smooth natural gestures, warm chuckle, friendly wave at the end, and precise lip-sync. "
        f"Speaking in the exact same loud, clear, warm, jovial grandfatherly voice from reference audio 1, Santa says: \"{part2_text}\" "
        "Soft fireplace crackle and gentle chimes in the background."
    )
    return [(prompt1, 15), (prompt2, 15)]


def render_with_replicate(
    slug: str,
    lines: list[tuple[str, float]],
    model_key: str,
    resolution: str | None,
    duration_mode: str,
    dry_run: bool,
) -> Path | None:
    spec = REPLICATE_MODELS[model_key]
    res = resolution or spec["default_resolution"]
    if res not in spec["resolutions"]:
        raise ValueError(f"Model {model_key} supports resolutions {spec['resolutions']}, got {res}")

    clips_spec = build_replicate_clips(lines, duration_mode)
    total_sec = sum(dur for _, dur in clips_spec)
    est_cost = total_sec * spec["rates"][res]
    print(f"Replicate plan: model={spec['slug']} resolution={res} clips={len(clips_spec)} ({total_sec}s) est_cost=${est_cost:.2f}")
    for idx, (prompt, dur) in enumerate(clips_spec, 1):
        print(f"  Clip {idx} ({dur}s): {prompt}")

    if dry_run:
        print("Dry-run complete (not submitted to Replicate).")
        return None

    load_env_file()
    if not os.environ.get("REPLICATE_API_TOKEN"):
        raise RuntimeError("Missing REPLICATE_API_TOKEN in environment or .env")

    import replicate  # lazy import so local ComfyUI mode doesn't require replicate SDK

    portrait_path, voice_path = ensure_replicate_refs()
    print(f"Uploading Santa references to Replicate ({portrait_path.name}, {voice_path.name})...")
    with open(portrait_path, "rb") as f_img, open(voice_path, "rb") as f_aud:
        portrait_url = replicate.files.create(f_img).urls["get"]
        voice_url = replicate.files.create(f_aud).urls["get"]

    work_dir = MEDIA_OUT_DIR / f"_replicate_{slug}_{model_key}_{res.lower()}"
    work_dir.mkdir(parents=True, exist_ok=True)

    rendered_paths: list[Path] = []
    prev_last_frame_url: str | None = None

    for idx, (prompt, dur) in enumerate(clips_spec, 1):
        ref_images = [prev_last_frame_url, portrait_url] if prev_last_frame_url else [portrait_url]
        payload = {
            "prompt": prompt,
            "reference_image_urls": ref_images,
            "reference_audio_urls": [voice_url],
            "duration": dur,
            "ratio": "9:16",
        }
        if model_key != "h3-highspeed":
            payload["resolution"] = res

        print(f"Submitting Clip {idx}/{len(clips_spec)} ({dur}s, {res}) to {spec['slug']}...", flush=True)
        t0 = time.time()
        output = replicate.run(spec["slug"], input=payload)
        elapsed = time.time() - t0
        clip_path = work_dir / f"clip_{idx}.mp4"
        with open(clip_path, "wb") as f_out:
            f_out.write(output.read())
        print(f"  Clip {idx} finished in {elapsed:.1f}s -> {clip_path} ({probe_duration(clip_path):.2f}s)", flush=True)
        rendered_paths.append(clip_path)

        if idx < len(clips_spec):
            last_png = extract_last_frame(clip_path, work_dir / f"clip_{idx}_last.png")
            with open(last_png, "rb") as f_last:
                prev_last_frame_url = replicate.files.create(f_last).urls["get"]

    if len(rendered_paths) == 1:
        return rendered_paths[0]

    combined_mp4 = work_dir / f"santa_{slug}_combined.mp4"
    concat_replicate_clips(rendered_paths[0], rendered_paths[1], combined_mp4)
    print(f"Combined {len(rendered_paths)} clips -> {combined_mp4} ({probe_duration(combined_mp4):.2f}s)")
    return combined_mp4


def main():
    parser = argparse.ArgumentParser(description="Personalized Santa Video Factory (Replicate MiniMax H3 or Local ComfyUI)")
    parser.add_argument("--name", required=True, help="Child's name (e.g., Alvin)")
    parser.add_argument("--facts", nargs="*", help="Up to 3 short facts about the child")
    parser.add_argument("--lines", nargs=4, help="Optional exact 4 spoken lines (7s, 8s, 8s, 7s)")
    parser.add_argument("--backend", choices=["replicate", "comfy"], default="replicate", help="Render backend (default: replicate)")
    parser.add_argument("--model", choices=list(REPLICATE_MODELS.keys()), default="h3-lite", help="Replicate MiniMax H3 model (default: h3-lite)")
    parser.add_argument("--resolution", choices=["480P", "768P", "2K"], default=None, help="Replicate output resolution (default: 480P for h3-lite)")
    parser.add_argument("--duration-mode", choices=["30s", "15s"], default="30s", help="Replicate total Santa duration: 30s (2x15s) or 15s (1x15s)")
    parser.add_argument("--mode", choices=["draft", "final"], default="draft", help="ComfyUI mode: draft=360P 4-step, final=480P 6-step")
    parser.add_argument("--seed", type=int, default=20261201, help="ComfyUI base seed (increments by 1 per segment)")
    parser.add_argument("--no-outro", action="store_true", help="Skip appending the 720p Rudolph & Elves window outro")
    parser.add_argument("--no-bgm", action="store_true", help="Skip mixing Christmas BGM")
    parser.add_argument("--dry-run", action="store_true", help="Preview prompts/workflow without submitting")
    args = parser.parse_args()

    slug = slugify(args.name)
    lines = build_lines(args.name, args.facts, args.lines)
    print(f"Script for {args.name} (backend={args.backend}):")
    for i, (txt, sec) in enumerate(lines, 1):
        print(f"  Seg {i} ({sec:.0f}s): {txt}")

    if args.backend == "replicate":
        raw_mp4 = render_with_replicate(
            slug=slug,
            lines=lines,
            model_key=args.model,
            resolution=args.resolution,
            duration_mode=args.duration_mode,
            dry_run=args.dry_run,
        )
        if raw_mp4 is None:
            return
        res_tag = (args.resolution or REPLICATE_MODELS[args.model]["default_resolution"]).lower()
        out_mp4 = MEDIA_OUT_DIR / f"santa_for_{slug}_{args.model}_{res_tag}.mp4"
        master_video(raw_mp4, out_mp4, add_outro=not args.no_outro, add_bgm=not args.no_bgm)
        return

    wf = build_workflow(slug, args.mode, lines, args.seed)
    wf_local = BASE_DIR / f"santa_{slug}_comfy_{args.mode}.json"
    wf_local.write_text(json.dumps(wf, indent=2, ensure_ascii=False), encoding="utf-8")
    if COMFY_WORKFLOWS_DIR.exists():
        shutil.copy2(wf_local, COMFY_WORKFLOWS_DIR / wf_local.name)
    print(f"Saved workflow: {wf_local}")

    if args.dry_run:
        print("Dry-run complete (not submitted to ComfyUI).")
        return

    if not check_comfy_server():
        print(
            "ERROR: Local ComfyUI is not running on http://127.0.0.1:8188.\n"
            "Start it first:\n"
            "  Set-Location E:\\ComfyUI_windows_portable\n"
            "  .\\python_embeded\\python.exe -s ComfyUI\\main.py --windows-standalone-build",
            file=sys.stderr,
        )
        sys.exit(1)

    ensure_santa_inputs()
    raw_mp4 = submit_and_wait(wf)
    out_mp4 = MEDIA_OUT_DIR / f"santa_for_{slug}_{args.mode}.mp4"
    master_video(raw_mp4, out_mp4, add_outro=not args.no_outro, add_bgm=not args.no_bgm)


if __name__ == "__main__":
    main()
