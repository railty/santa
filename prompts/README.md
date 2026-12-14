# Santa Workshop Prompts

All LLM and MiniMax H3 video generation prompts live here as the single source of truth, shared by:
- **Cloudflare Worker** (`cloudflare/src/index.ts`) — bundled at build time via Wrangler `Text` rules
- **Local Node Server & GPU Worker** (`server/src/prompts.ts`)
- **Python CLI** (`make_santa_video.py`)

## Files
- `scenes.json` — Single source of truth for all 6 Santa video scenes (`fireplace_cabin`, `toy_workshop`, `reindeer_stable`, `cookie_kitchen`, `mailroom_globe`, `northern_lights`), including scene portraits, cast cameo refs (`mrs_claus`, `elf_1`, `elf_2`, `rudolph`), setting prompts, and matching outro clip paths.
- `llm-santa-script.md` — System prompt for generating scene-neutral personalized Santa scripts (with kid-safe & on-topic guardrails). Placeholders: `{{timingHint}}`, `{{linesExample}}`.
- `minimax-replicate-15s.md` — Replicate/MiniMax H3 single 15s clip prompt. Placeholders: `{{cameraAndRoom}}`, `{{santaAction15s}}`, `{{cameoBeat}}`, `{{spokenText}}`, `{{ambient}}`.
- `minimax-replicate-30s-part1.md` — Replicate/MiniMax H3 30s Clip 1 prompt. Placeholders: `{{cameraAndRoom}}`, `{{santaAction30sPart1}}`, `{{spokenText}}`, `{{ambient}}`.
- `minimax-replicate-30s-part2.md` — Replicate/MiniMax H3 30s Clip 2 continuation prompt. Placeholders: `{{santaContinuation}}`, `{{cameoBeat}}`, `{{spokenText}}`, `{{ambientEnding}}`.
- `minimax-comfy-seg1.md` — Local ComfyUI MiniMax H3 Segment 1 prompt. Placeholders: `{{cameraAndRoom}}`, `{{spokenText}}`, `{{ambient}}`.
- `minimax-comfy-seg-cont.md` — Local ComfyUI MiniMax H3 continuation segment prompt. Placeholders: `{{comfyRoomShort}}`, `{{endingAction}}`, `{{cameoBeat}}`, `{{speechVerb}}`, `{{spokenText}}`, `{{ambientEnding}}`.
