# Santa Video Factory — Cloud & Serverless Deployment Package

This folder contains every asset, workflow template, manifest, and script needed to deploy and run the **MiniMax H3 Personalized Santa Video Factory** on any hosted ComfyUI GPU server (**Modal**, **RunPod Serverless / Pod**, **ComfyDeploy**, or your local machine).

---

## 1. Package Contents

```text
deploy/
├── DEPLOY.md                           # This guide
├── models_manifest.json                # Exact custom node + 5 model filenames & sizes (~39.14 GB)
├── comfy_inputs/                       # Must be uploaded to ComfyUI's input/ directory
│   ├── santa_portrait.png              # Locks Santa's face, beard, suit, and cabin
│   └── santa_ref_6s.mp4                # 6s 24fps H.264 clip locking Santa's voice & motion
├── workflows/                          # API-format ComfyUI workflow JSON templates
│   ├── santa_template_draft_360p.json  # Fast 360P, 4 steps
│   └── santa_template_final_480p.json  # High-quality 480P, 6 steps
├── postprocess_assets/                 # Used by ffmpeg after ComfyUI renders Santa
│   ├── rudolph_elves_outro_720p.mp4    # Reusable 7.5s live-action Rudolph & Elves window outro
│   └── bgm_christmas.wav               # Reusable 40s Christmas celesta & warm strings BGM
├── cast_refs/                          # Full 5-character theatrical live-action cast portraits
│   ├── santa.jpg
│   ├── mrs_claus.jpg
│   ├── elf_1.jpg
│   ├── elf_2.jpg
│   └── rudolph.jpg
└── scripts/
    ├── make_santa_video.py             # Cloud- & local-ready CLI (auto-uploads, submits, downloads, masters)
    └── make_bgm.py                     # Local Python BGM synthesizer
```

---

## 2. Server Prerequisites (Install Once on Cloud Volume / Image)

Because model weights are ~**39.14 GB**, they are **not** bundled in this folder—download them once onto your cloud GPU's persistent volume (recommended **100 GB** disk/network volume).

### Required Custom Node Pack
```bash
comfy node install aicg3d-h3-suite
```
*(Tested with `aicg3d-h3-suite` `v1.1.31` on ComfyUI `v0.47.0+`.)*

### Required Model Weights (5 files, `39.14 GB` total)

| Role | Exact ComfyUI Path | Size |
| --- | --- | ---: |
| Diffusion Model (`ref2va`) | `models/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors` | 19.53 GB |
| Text Encoder | `models/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | 14.61 GB |
| Video VAE | `models/vae/minimax_h3_video_vae_int8_convrot.safetensors` | 2.62 GB |
| Audio VAE | `models/vae/minimax_h3_audio_vae_fp32.safetensors` | 0.56 GB |
| 4-Step Turbo LoRA | `models/loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors` | 1.82 GB |

See [models_manifest.json](models_manifest.json) for machine-readable metadata.

---

## 3. Running Against Any Hosted ComfyUI Server

Once your hosted ComfyUI server (RunPod Pod, Modal endpoint, etc.) is up with the custom node and 5 weights above, run from this `deploy/` folder:

```powershell
# Point to your hosted ComfyUI URL (or omit for local http://127.0.0.1:8188)
$env:COMFY_URL = "https://<your-pod-id>-8188.proxy.runpod.net"

# 1) Fast 360P draft preview
python scripts/make_santa_video.py --name "Mia" --facts `
  "you've been so kind and helpful this year" `
  "you love drawing and reading books" `
  "you always share with your friends" `
  --mode draft

# 2) Final 480P 6-step (or --mode 720p --vram-tier 24G on an RTX 4090 / L40S / A100)
python scripts/make_santa_video.py --name "Mia" --facts `
  "you've been so kind and helpful this year" `
  "you love drawing and reading books" `
  "you always share with your friends" `
  --mode final --seed 20261201
```

**What `scripts/make_santa_video.py` does automatically:**
1. Uploads `comfy_inputs/santa_portrait.png` and `comfy_inputs/santa_ref_6s.mp4` to the remote server via `POST /upload/image` (pass `--skip-upload` after the first run).
2. Builds the 4-segment (`7s + 8s + 8s + 7s`) MiniMax H3 workflow JSON and submits it to `POST /prompt`.
3. Polls `/history/<prompt_id>` until complete and downloads the `.mp4` via `/view`.
4. Upscales cleanly to `720×1280`, crossfades into `postprocess_assets/rudolph_elves_outro_720p.mp4`, mixes `postprocess_assets/bgm_christmas.wav` (ducked under speech, swelling on the outro), adds a `1.8s` fade-to-dark, and saves to `deploy/output/santa_for_<name>_<mode>.mp4`.

---

## 4. Provider Quick Notes

### RunPod (Pod or Serverless + Network Volume)
1. Create a **100 GB Network Volume** mounted at `/workspace`.
2. Start a ComfyUI template pod attached to `/workspace`, install `aicg3d-h3-suite`, and download the 5 `.safetensors` files into `/workspace/ComfyUI/models/...` (per table above).
3. Expose port `8188` (Pod) and run `scripts/make_santa_video.py --comfy-url https://<pod-id>-8188.proxy.runpod.net ...` — or attach that exact same Network Volume to a **RunPod Serverless** ComfyUI worker for scale-to-zero API calls.

### Modal (Serverless Python + `modal.Volume`)
1. Create a persistent `modal.Volume.from_name("minimax-h3-models", create_if_missing=True)` and download the 5 `.safetensors` files into it once.
2. Build a `modal.Image` with ComfyUI + `aicg3d-h3-suite` + `ffmpeg`, mount the volume at `/root/ComfyUI/models`, and bundle `deploy/comfy_inputs/` and `deploy/postprocess_assets/` into the image or volume.
3. Expose a `@modal.fastapi_endpoint(method="POST")` on an `L40S` or `A100` GPU (`min_containers=0` for true \$0 idle cost) that calls `build_workflow(...)` + ComfyUI + `master_video(...)` and returns the finished `.mp4`.
