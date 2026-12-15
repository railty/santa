import { ArrowRight, Play, Sparkles } from "lucide-react";
import { useState } from "react";
import { useChatStore } from "../store/useChatStore";
import type { SantaSceneId } from "../types";
import { SampleVideoModal, type SampleVideoPreview } from "./SampleVideoModal";

interface StarterExample {
  id: string;
  sceneId: SantaSceneId;
  sceneLabel: string;
  thumbnail: string;
  sampleVideo: string;
  shortPrompt: string;
  fullPrompt: string;
}

const STARTER_EXAMPLES: readonly StarterExample[] = [
  {
    id: "alvin",
    sceneId: "fireplace_cabin",
    sceneLabel: "Cozy Fireplace Cabin",
    thumbnail: "/scenes/fireplace_cabin.jpg",
    sampleVideo: "/api/media/samples/fireplace_cabin.mp4?v=2",
    shortPrompt:
      "Alvin, 5 — takes great care of his little sister and helps his parents around the house",
    fullPrompt:
      "Alvin, 5 years old boy, he has been a good boy this year, taking care of his little sister and helping his parents around the house",
  },
  {
    id: "mia",
    sceneId: "cookie_kitchen",
    sceneLabel: "Mrs. Claus's Cookie Kitchen",
    thumbnail: "/scenes/cookie_kitchen.jpg",
    sampleVideo: "/api/media/samples/cookie_kitchen.mp4?v=2",
    shortPrompt: "Mia, 7 — loves drawing & baking cookies, always shares with friends",
    fullPrompt:
      "Mia, 7 years old girl, she has been so kind and helpful this year, loves drawing and baking cookies, and always shares with her friends",
  },
  {
    id: "leo",
    sceneId: "northern_lights",
    sceneLabel: "Northern Lights Porch",
    thumbnail: "/scenes/northern_lights.jpg",
    sampleVideo: "/api/media/samples/northern_lights.mp4?v=2",
    shortPrompt:
      "Leo, 4 — loves dinosaurs & trains, learned to ride his bike, feeds the puppy",
    fullPrompt:
      "Leo, 4 years old boy, he loves dinosaurs and trains, just learned to ride his bike, and helps feed the family puppy every morning",
  },
];

export function ChatStarters() {
  const setDraftInput = useChatStore((s) => s.setDraftInput);
  const setSelectedScene = useChatStore((s) => s.setSelectedScene);
  const isDrafting = useChatStore((s) => s.isDrafting);
  const [activePreview, setActivePreview] = useState<SampleVideoPreview | null>(null);

  const applyStarter = (example: StarterExample) => {
    setSelectedScene(example.sceneId);
    setDraftInput(example.fullPrompt, true);
  };

  return (
    <div className="pl-11">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
        <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
        <span>Click a prompt to customize, or play its sample video on the right</span>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {STARTER_EXAMPLES.map((example) => (
          <div
            key={example.id}
            className="flex items-center gap-2 overflow-hidden rounded-xl border border-slate-200 bg-white p-2 shadow-2xs transition hover:border-amber-400/60 hover:shadow-md dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-amber-400/45 dark:hover:bg-white/[0.06]"
          >
            {/* Left: clickable prompt */}
            <button
              type="button"
              disabled={isDrafting}
              onClick={() => applyStarter(example)}
              className="group min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition hover:bg-amber-50/70 disabled:opacity-50 dark:hover:bg-white/[0.05]"
            >
              <div className="mb-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                {example.sceneLabel}
              </div>
              <p className="line-clamp-2 text-xs leading-snug text-slate-700 group-hover:text-slate-950 dark:text-slate-200 dark:group-hover:text-white">
                &ldquo;{example.shortPrompt}&rdquo;
              </p>
            </button>

            {/* Middle: arrow showing prompt -> generated video */}
            <div
              aria-hidden="true"
              title="Generates this video"
              className="flex shrink-0 items-center justify-center rounded-full bg-amber-500/12 p-1.5 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </div>

            {/* Right: clickable <video> preview */}
            <button
              type="button"
              onClick={() =>
                setActivePreview({
                  title: example.sceneLabel,
                  videoUrl: example.sampleVideo,
                  posterUrl: example.thumbnail,
                  prompt: example.fullPrompt,
                  actionLabel: "Use this prompt",
                  onAction: () => applyStarter(example),
                })
              }
              aria-label={`Play ${example.sceneLabel} sample video`}
              title={`Play ${example.sceneLabel} sample video`}
              className="group relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-900 ring-1 ring-slate-200 transition hover:ring-2 hover:ring-amber-400 dark:ring-white/15 dark:hover:ring-amber-400"
            >
              <video
                src={example.sampleVideo}
                poster={example.thumbnail}
                preload="none"
                muted
                playsInline
                className="pointer-events-none h-full w-full object-cover object-[center_20%] transition duration-300 group-hover:scale-[1.05]"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 transition group-hover:bg-black/15">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white shadow-md backdrop-blur-xs transition group-hover:scale-110 group-hover:bg-red-600">
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                </span>
              </div>
            </button>
          </div>
        ))}
      </div>

      <SampleVideoModal preview={activePreview} onClose={() => setActivePreview(null)} />
    </div>
  );
}
