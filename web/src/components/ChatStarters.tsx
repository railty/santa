import { Sparkles } from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import type { SantaSceneId } from "../types";

interface StarterExample {
  id: string;
  sceneId: SantaSceneId;
  sceneLabel: string;
  thumbnail: string;
  shortPrompt: string;
  fullPrompt: string;
}

const STARTER_EXAMPLES: readonly StarterExample[] = [
  {
    id: "alvin",
    sceneId: "fireplace_cabin",
    sceneLabel: "Cozy Fireplace Cabin",
    thumbnail: "/scenes/fireplace_cabin.jpg",
    shortPrompt: "Alvin, 5 — takes great care of his little sister and helps his parents around the house",
    fullPrompt:
      "Alvin, 5 years old boy, he has been a good boy this year, taking care of his little sister and helping his parents around the house",
  },
  {
    id: "mia",
    sceneId: "cookie_kitchen",
    sceneLabel: "Mrs. Claus's Cookie Kitchen",
    thumbnail: "/scenes/cookie_kitchen.jpg",
    shortPrompt: "Mia, 7 — loves drawing & baking cookies, always shares with friends",
    fullPrompt:
      "Mia, 7 years old girl, she has been so kind and helpful this year, loves drawing and baking cookies, and always shares with her friends",
  },
  {
    id: "leo",
    sceneId: "northern_lights",
    sceneLabel: "Northern Lights Porch",
    thumbnail: "/scenes/northern_lights.jpg",
    shortPrompt: "Leo, 4 — loves dinosaurs & trains, learned to ride his bike, feeds the puppy",
    fullPrompt:
      "Leo, 4 years old boy, he loves dinosaurs and trains, just learned to ride his bike, and helps feed the family puppy every morning",
  },
];

export function ChatStarters() {
  const setDraftInput = useChatStore((s) => s.setDraftInput);
  const setSelectedScene = useChatStore((s) => s.setSelectedScene);
  const isDrafting = useChatStore((s) => s.isDrafting);

  return (
    <div className="pl-11">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
        <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
        <span>Click an example to customize below, or type your own</span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {STARTER_EXAMPLES.map((example) => (
          <button
            key={example.id}
            type="button"
            disabled={isDrafting}
            onClick={() => {
              setSelectedScene(example.sceneId);
              setDraftInput(example.fullPrompt, true);
            }}
            className="group flex flex-row items-center gap-3 overflow-hidden rounded-xl border border-slate-200 bg-white p-2 text-left shadow-2xs transition hover:border-amber-400/70 hover:shadow-md disabled:opacity-50 sm:flex-col sm:items-stretch sm:gap-0 sm:p-0 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-amber-400/50 dark:hover:bg-white/[0.07]"
          >
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-slate-900 sm:h-20 sm:w-full sm:rounded-none">
              <img
                src={example.thumbnail}
                alt={example.sceneLabel}
                loading="lazy"
                className="h-full w-full object-cover object-[center_22%] transition duration-300 group-hover:scale-[1.04]"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-8 bg-gradient-to-t from-black/75 to-transparent sm:block" />
              <span className="absolute bottom-1 left-2 hidden rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-amber-200 backdrop-blur-xs sm:inline-block">
                {example.sceneLabel}
              </span>
            </div>

            <div className="min-w-0 flex-1 sm:p-2.5">
              <div className="mb-0.5 text-[11px] font-semibold text-amber-700 sm:hidden dark:text-amber-300">
                {example.sceneLabel}
              </div>
              <p className="line-clamp-2 text-xs leading-snug text-slate-700 group-hover:text-slate-950 dark:text-slate-200 dark:group-hover:text-white">
                &ldquo;{example.shortPrompt}&rdquo;
              </p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
