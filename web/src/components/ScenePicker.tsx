import { Check, Shuffle } from "lucide-react";
import { SANTA_SCENES } from "../lib/scenes";
import { useChatStore } from "../store/useChatStore";

export function ScenePicker() {
  const selectedScene = useChatStore((s) => s.selectedScene);
  const setSelectedScene = useChatStore((s) => s.setSelectedScene);

  return (
    <div className="pl-11">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Choose Santa&apos;s Scene
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pick a North Pole backdrop or let Santa surprise you, then type your message below.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSelectedScene("random")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            selectedScene === "random"
              ? "border-amber-500 bg-amber-500/15 text-amber-800 shadow-xs dark:border-amber-400 dark:bg-amber-400/15 dark:text-amber-200"
              : "border-slate-200 bg-white text-slate-600 hover:border-amber-400/60 hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-amber-400/50 dark:hover:text-white"
          }`}
        >
          <Shuffle className="h-3.5 w-3.5" />
          <span>Surprise Me (Random)</span>
          {selectedScene === "random" && <Check className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {SANTA_SCENES.map((scene) => {
          const isSelected = selectedScene === scene.id;
          return (
            <button
              key={scene.id}
              type="button"
              onClick={() => setSelectedScene(isSelected ? "random" : scene.id)}
              aria-pressed={isSelected}
              className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition ${
                isSelected
                  ? "border-amber-500 ring-2 ring-amber-500/40 dark:border-amber-400 dark:ring-amber-400/35"
                  : "border-slate-200 bg-white hover:border-amber-400/70 hover:shadow-md dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-amber-400/50"
              }`}
            >
              <div className="relative aspect-[3/4] w-full overflow-hidden bg-slate-900">
                <img
                  src={scene.thumbnail}
                  alt={scene.title}
                  loading="lazy"
                  className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

                {isSelected && (
                  <span className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-white shadow-md">
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  </span>
                )}

                <div className="absolute inset-x-0 bottom-0 p-2.5">
                  <div className="text-xs font-semibold leading-tight text-white drop-shadow-xs">
                    {scene.title}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-200/90">
                    {scene.description}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
