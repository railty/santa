#!/usr/bin/env python3
"""
Cloud- & Local-Ready Personalized Santa Video Factory (ComfyUI MiniMax H3)
--------------------------------------------------------------------------
Works against either local ComfyUI (http://127.0.0.1:8188) OR any hosted/remote
ComfyUI server (RunPod Pod, Modal web endpoint, ComfyDeploy, etc.) via
--comfy-url or the COMFY_URL environment variable.

Automatically uploads santa_portrait.png & santa_ref_6s.mp4 via ComfyUI's
/upload/image endpoint when targeting a remote server, downloads the generated
MP4 via /view, appends the 720p Rudolph & Elves window outro, mixes Christmas
BGM, and exports a phone-ready 720x1280 H.264 MP4.
"""

import argparse
import json
import mimetypes
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

DEPLOY_DIR = Path(__file__).resolve().parent.parent
COMFY_INPUTS_DIR = DEPLOY_DIR / "comfy_inputs"
POST_ASSETS_DIR = DEPLOY_DIR / "postprocess_assets"
OUT_DIR = DEPLOY_DIR / "output"

SANTA_PORTRAIT = COMFY_INPUTS_DIR / "santa_portrait.png"
SANTA_REF_VIDEO = COMFY_INPUTS_DIR / "santa_ref_6s.mp4"
OUTRO_CLIP = POST_ASSETS_DIR / "rudolph_elves_outro_720p.mp4"
BGM_FILE = POST_ASSETS_DIR / "bgm_christmas.wav"


def slugify(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", text.strip().lower()).strip("_")
    return s or "kid"


def check_server(comfy_url: str) -> bool:
    try:
        with urllib.request.urlopen(f"{comfy_url}/system_stats", timeout=5) as resp:
            return resp.status == 200
    except Exception:
        return False


def upload_input_file(comfy_url: str, local_path: Path):
    """Upload a local image/video file into ComfyUI's input/ directory via /upload/image."""
    boundary = f"----SantaBoundary{uuid.uuid4().hex}"
    mime = mimetypes.guess_type(local_path.name)[0] or "application/octet-stream"
    file_bytes = local_path.read_bytes()

    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="image"; filename="{local_path.name}"\r\n'
        f"Content-Type: {mime}\r\n\r\n"
    ).encode("utf-8") + file_bytes + (
        f"\r\n--{boundary}\r\n"
        f'Content-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n'
        f"--{boundary}--\r\n"
    ).encode("utf-8")

    req = urllib.request.Request(
        f"{comfy_url}/upload/image",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        res = json.loads(resp.read().decode("utf-8"))
    print(f"Uploaded {local_path.name} -> {res.get('name', local_path.name)}")


def build_lines(name: str, facts: list[str] | None, custom_lines: list[str] | None) -> list[tuple[str, float]]:
    if custom_lines:
        if len(custom_lines) != 4:
            raise ValueError("--lines requires exactly 4 sentences (7s, 8s, 8s, 7s).")
        return list(zip(custom_lines, [7.0, 8.0, 8.0, 7.0]))

    f = [x.strip().rstrip(".!") for x in (facts or []) if x.strip()]
    fact1 = f[0] if len(f) >= 1 else "you've been so kind and wonderful this year"
    fact2 = f[1] if len(f) >= 2 else "you've been helping your family and working so hard"
    fact3 = f[2] if len(f) >= 3 else "you've been learning so many amazing new things"

    return [
        (f"Ho, ho, ho! Merry Christmas, {name}! It's Santa Claus calling from the North Pole!", 7.0),
        (f"I just checked my Nice List, and your name is right at the top—{fact1}!", 8.0),
        (f"My elves also told me {fact2}. Santa is so proud of you, {name}!", 8.0),
        (f"And I heard {fact3}! Get plenty of sleep on Christmas Eve—Merry Christmas! Ho, ho, ho!", 7.0),
    ]


def build_workflow(slug: str, mode: str, lines: list[tuple[str, float]], base_seed: int, vram_tier: str) -> dict:
    resolution = "360P" if mode == "draft" else ("720P" if mode == "720p" else "480P")
    steps = 4 if mode == "draft" else 6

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
            "_meta": {"title": f"Sequence Global Config ({resolution} 9:16, {steps} Steps)"},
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
                "vram_tier": vram_tier,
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
            "inputs": {"sequence_config": ["2", 0], "media": ["3", 0], "prompt": seg_prompts[0], "seconds": lines[0][1], "seed": base_seed, "guide_frame_idx": 0},
        },
        "5": {
            "class_type": "AICG3D_H3SequenceSegment",
            "_meta": {"title": "Segment 2: Nice List (8s)"},
            "inputs": {"sequence_config": ["2", 0], "previous_segment": ["4", 0], "media": ["3", 0], "prompt": seg_prompts[1], "seconds": lines[1][1], "seed": base_seed + 1, "guide_frame_idx": 0},
        },
        "6": {
            "class_type": "AICG3D_H3SequenceSegment",
            "_meta": {"title": "Segment 3: Praise (8s)"},
            "inputs": {"sequence_config": ["2", 0], "previous_segment": ["5", 0], "media": ["3", 0], "prompt": seg_prompts[2], "seconds": lines[2][1], "seed": base_seed + 2, "guide_frame_idx": 0},
        },
        "7": {
            "class_type": "AICG3D_H3SequenceSegment",
            "_meta": {"title": "Segment 4: Sign-Off (7s)"},
            "inputs": {"sequence_config": ["2", 0], "previous_segment": ["6", 0], "media": ["3", 0], "prompt": seg_prompts[3], "seconds": lines[3][1], "seed": base_seed + 3, "guide_frame_idx": 0},
        },
        "8": {
            "class_type": "AICG3D_H3SequenceCombine",
            "_meta": {"title": "Combine All 4 Segments"},
            "inputs": {"final_segment": ["7", 0], "filename_prefix": f"video/santa_{slug}_{mode}_raw"},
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
            "inputs": {"images": ["9", 0], "fps": 24.0, "audio": ["10", 0], "bit_depth": "auto", "color_space": "sRGB", "chroma_subsampling": "auto", "codec": "h264"},
        },
        "12": {
            "class_type": "SaveVideo",
            "_meta": {"title": f"Save {resolution} MP4"},
            "inputs": {"video": ["11", 0], "filename_prefix": f"video/santa_{slug}_{mode}_loud", "format": "auto", "format.codec": "auto"},
        },
    }


def submit_wait_and_download(comfy_url: str, workflow: dict, download_to: Path) -> Path:
    payload = json.dumps({"prompt": workflow}).encode("utf-8")
    req = urllib.request.Request(
        f"{comfy_url}/prompt",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    prompt_id = data["prompt_id"]
    print(f"Submitted to {comfy_url}: prompt_id={prompt_id}")

    t0 = time.time()
    while True:
        time.sleep(15)
        with urllib.request.urlopen(f"{comfy_url}/history/{prompt_id}", timeout=15) as resp:
            hist = json.loads(resp.read().decode("utf-8"))
        if prompt_id in hist:
            entry = hist[prompt_id]
            status = entry.get("status", {}).get("status_str")
            print(f"ComfyUI finished: status={status} elapsed={time.time() - t0:.1f}s")
            if status != "success":
                raise RuntimeError(f"ComfyUI job failed: {entry.get('status')}")
            items = entry.get("outputs", {}).get("12", {}).get("images", [])
            if not items:
                raise RuntimeError("No output video found on node 12")
            fname = items[0]["filename"]
            sub = items[0].get("subfolder", "")
            ftype = items[0].get("type", "output")
            q = urllib.parse.urlencode({"filename": fname, "subfolder": sub, "type": ftype})
            download_to.parent.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve(f"{comfy_url}/view?{q}", str(download_to))
            print(f"Downloaded raw MP4 -> {download_to}")
            return download_to
        print(f"  rendering... ({int(time.time() - t0)}s elapsed)", flush=True)


def probe_duration(path: Path) -> float:
    return float(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
            text=True,
        ).strip()
    )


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

    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error",
            *inputs,
            "-filter_complex", v_chain + a_chain,
            "-map", "[v]", "-map", "[a]",
            "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
            str(out_mp4),
        ],
        check=True,
    )
    print(f"Mastered final MP4: {out_mp4} ({probe_duration(out_mp4):.2f}s, 720x1280)")


def main():
    parser = argparse.ArgumentParser(description="Cloud- & Local-Ready Santa Video Factory (ComfyUI MiniMax H3)")
    parser.add_argument("--name", required=True, help="Child's name")
    parser.add_argument("--facts", nargs="*", help="Up to 3 short facts about the child")
    parser.add_argument("--lines", nargs=4, help="Optional exact 4 spoken lines (7s, 8s, 8s, 7s)")
    parser.add_argument("--mode", choices=["draft", "final", "720p"], default="draft", help="draft=360P 4-step, final=480P 6-step, 720p=720P 6-step (24GB+ GPU)")
    parser.add_argument("--vram-tier", default="16G", help="MiniMax H3 vram_tier (16G, 24G, 48G, 80G)")
    parser.add_argument("--comfy-url", default=os.environ.get("COMFY_URL", "http://127.0.0.1:8188"), help="ComfyUI server URL (default: COMFY_URL env or http://127.0.0.1:8188)")
    parser.add_argument("--seed", type=int, default=20261201, help="Base seed")
    parser.add_argument("--skip-upload", action="store_true", help="Skip uploading santa_portrait.png & santa_ref_6s.mp4")
    parser.add_argument("--no-outro", action="store_true", help="Skip appending rudolph_elves_outro_720p.mp4")
    parser.add_argument("--no-bgm", action="store_true", help="Skip mixing bgm_christmas.wav")
    parser.add_argument("--dry-run", action="store_true", help="Write workflow JSON without submitting")
    args = parser.parse_args()

    comfy_url = args.comfy_url.rstrip("/")
    slug = slugify(args.name)
    lines = build_lines(args.name, args.facts, args.lines)
    wf = build_workflow(slug, args.mode, lines, args.seed, args.vram_tier)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    wf_path = OUT_DIR / f"santa_{slug}_{args.mode}_workflow.json"
    wf_path.write_text(json.dumps(wf, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved workflow JSON: {wf_path}")

    if args.dry_run:
        return

    if not check_server(comfy_url):
        print(f"ERROR: ComfyUI server not reachable at {comfy_url}", file=sys.stderr)
        sys.exit(1)

    if not args.skip_upload:
        upload_input_file(comfy_url, SANTA_PORTRAIT)
        upload_input_file(comfy_url, SANTA_REF_VIDEO)

    raw_mp4 = OUT_DIR / f"santa_{slug}_{args.mode}_raw.mp4"
    submit_wait_and_download(comfy_url, wf, raw_mp4)

    final_mp4 = OUT_DIR / f"santa_for_{slug}_{args.mode}.mp4"
    master_video(raw_mp4, final_mp4, add_outro=not args.no_outro, add_bgm=not args.no_bgm)


if __name__ == "__main__":
    main()
