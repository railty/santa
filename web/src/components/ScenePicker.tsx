import { Check, Play, Shuffle } from "lucide-react";
import { useState } from "react";
import { SANTA_SCENES } from "../lib/scenes";
import { useUiStore } from "../store/useUiStore";
import { SampleVideoModal, type SampleVideoPreview } from "./SampleVideoModal";

export function ScenePicker() {
  const defaultScene = useUiStore((s) => s.defaultScene);
  const setDefaultScene = useUiStore((s) => s.setDefaultScene);
  const [activePreview, setActivePreview] = useState<SampleVideoPreview | null>(null);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
            Default Video Scene
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pick a favorite North Pole backdrop, watch a sample clip, or leave on Random.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDefaultScene("random")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            defaultScene === "random"
              ? "border-amber-500 bg-amber-500/15 text-amber-800 shadow-xs dark:border-amber-400 dark:bg-amber-400/15 dark:text-amber-200"
              : "border-slate-200 bg-white text-slate-600 hover:border-amber-400/60 hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-amber-400/50 dark:hover:text-white"
          }`}
        >
          <Shuffle className="h-3.5 w-3.5" />
          <span>Surprise Me (Random)</span>
          {defaultScene === "random" && <Check className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {SANTA_SCENES.map((scene) => {
          const isSelected = defaultScene === scene.id;
          return (
            <div
              key={scene.id}
              className={`group relative overflow-hidden rounded-xl border transition ${
                isSelected
                  ? "border-amber-500 ring-2 ring-amber-500/40 dark:border-amber-400 dark:ring-amber-400/35"
                  : "border-slate-200 bg-white hover:border-amber-400/70 hover:shadow-md dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-amber-400/50"
              }`}
            >
              <button
                type="button"
                onClick={() => setDefaultScene(isSelected ? "random" : scene.id)}
                aria-pressed={isSelected}
                className="relative block aspect-[3/4] w-full overflow-hidden bg-slate-900 text-left"
              >
                {scene.sampleVideo ? (
                  <video
                    src={scene.sampleVideo}
                    poster={scene.thumbnail}
                    preload="none"
                    muted
                    playsInline
                    className="pointer-events-none h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <img
                    src={scene.thumbnail}
                    alt={scene.title}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]"
                  />
                )}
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
              </button>

              {scene.sampleVideo && (
                <button
                  type="button"
                  onClick={() =>
                    setActivePreview({
                      videoId: scene.id,
                      source: "scene_picker",
                      title: scene.title,
                      videoUrl: scene.sampleVideo!,
                      posterUrl: scene.thumbnail,
                      prompt: scene.samplePrompt,
                      actionLabel: isSelected ? "Selected as default" : "Set as default scene",
                      onAction: () => setDefaultScene(scene.id),
                    })
                  }
                  aria-label={`Play ${scene.title} sample video`}
                  className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white shadow-md backdrop-blur-xs transition hover:bg-red-600"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span>Preview</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      <SampleVideoModal preview={activePreview} onClose={() => setActivePreview(null)} />
    </div>
  );
}
