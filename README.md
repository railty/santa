# Santa's Video Workshop (Web App + CLI)

Generate personalized vertical (`9:16`, `720×1280`) Santa Claus videos for any child using **Replicate `minimax/h3-*`** or **Local ComfyUI (\$0 API cost)**, automatically stitching the `720p` Rudolph & Elves window outro and Christmas celesta BGM.

## Web App (`server/` + `web/`)

- **Frontend (`web/`)**: Vite + React + TypeScript + Zustand + Tailwind CSS chat UI with live SSE progress and inline script editing.
- **Backend (`server/`)**: Node.js + TypeScript + Express + `@mariozechner/pi-ai` (configurable LLM) + modular video providers (`replicate`, `comfyui`) + `ffmpeg` post-processing.

### Setup

1. Copy `.env.example` to `.env` and fill in your LLM key and video provider settings:
   ```powershell
   Copy-Item .env.example .env
   ```
   - **LLM**: Set `OPENAI_API_KEY` + `OPENAI_BASE_URL` + `OPENAI_MODEL`, or `LLM_PROVIDER` + `LLM_MODEL` with the corresponding provider key (e.g. `GEMINI_API_KEY`).
   - **Video Provider**: Set `VIDEO_PROVIDER=replicate` (with `REPLICATE_API_TOKEN`) or `VIDEO_PROVIDER=comfyui` (with local ComfyUI running on `http://127.0.0.1:8188`).

2. Install dependencies:
   ```powershell
   Set-Location server; npm install
   Set-Location ..\web; npm install
   ```

3. Run in two terminals:
   ```powershell
   # Terminal 1 — Backend (http://localhost:3001)
   Set-Location server; npm run dev

   # Terminal 2 — Frontend (http://localhost:5173)
   Set-Location web; npm run dev
   ```

## CLI (`make_santa_video.py`)

You can also generate videos directly from the command line:

```powershell
# Replicate (default: minimax/h3-lite @ 480P, 30s) + Rudolph outro + BGM
python make_santa_video.py --name "Mia" --facts `
  "you've been so kind and helpful this year" `
  "you love drawing and reading books" `
  "you always share with your friends"

# Single-shot 15s Santa video
python make_santa_video.py --name "Mia" --facts `
  "you've been so kind and helpful this year" `
  --duration-mode 15s

# Local ComfyUI ($0, requires ComfyUI running on http://127.0.0.1:8188)
python make_santa_video.py --name "Mia" --facts `
  "you've been so kind and helpful this year" `
  --backend comfy --mode draft
```

## Key Project Files

- `server/` — Node/TS backend (`pi-ai` script drafting, `replicate` & `comfyui` providers, `ffmpeg` mastering, SSE job progress)
- `web/` — Vite + React + Zustand + Tailwind chat frontend
- `make_santa_video.py` — Standalone Python CLI video factory
- `assets/rudolph_elves_outro_720p.mp4` — Reusable `7.5s` Rudolph & Elves window outro
- `assets/santa_voice_ref.mp3` — Santa voice reference audio
- `media/bgm_christmas.wav` — Reusable Christmas celesta & strings BGM (`make_bgm.py`)
- `refs/` & `deploy/` — Character portraits and ComfyUI deployment assets
