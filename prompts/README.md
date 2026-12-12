# Santa Workshop Prompts

All LLM and MiniMax H3 video generation prompts live here as the single source of truth, shared by:
- **Cloudflare Worker** (`cloudflare/src/index.ts`) — bundled at build time via Wrangler `Text` rules
- **Local Node Server & GPU Worker** (`server/src/prompts.ts`)
- **Python CLI** (`make_santa_video.py`)

## Files
- `llm-santa-script.md` — System prompt for generating personalized Santa scripts (with kid-safe & on-topic guardrails). Placeholders: `{{timingHint}}`, `{{linesExample}}`.
- `minimax-replicate-15s.md` — Replicate MiniMax H3 single 15s clip prompt. Placeholders: `{{mrsClausBeat}}`, `{{spokenText}}`.
- `minimax-replicate-30s-part1.md` — Replicate MiniMax H3 30s Clip 1 prompt. Placeholder: `{{spokenText}}`.
- `minimax-replicate-30s-part2.md` — Replicate MiniMax H3 30s Clip 2 continuation prompt. Placeholders: `{{mrsClausBeat}}`, `{{spokenText}}`.
- `minimax-comfy-seg1.md` — Local ComfyUI MiniMax H3 Segment 1 prompt. Placeholder: `{{spokenText}}`.
- `minimax-comfy-seg-cont.md` — Local ComfyUI MiniMax H3 continuation segment prompt. Placeholders: `{{endingAction}}`, `{{mrsClausBeat}}`, `{{speechVerb}}`, `{{spokenText}}`, `{{ambientEnding}}`.
- `mrs-claus-replicate-15s.md`, `mrs-claus-replicate-30s.md`, `mrs-claus-comfy.md` — Optional Mrs. Claus cameo beat snippets injected into `{{mrsClausBeat}}`.
