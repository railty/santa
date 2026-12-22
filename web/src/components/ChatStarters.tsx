import { ArrowRight, Gift, Play, Sparkles, Wand2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { formatCents, useCreditsStore } from "../store/useCreditsStore";
import type { SantaSceneId } from "../types";
import { SampleVideoModal, type SampleVideoPreview } from "./SampleVideoModal";

interface StarterExample {
  id: string;
  childName: string;
  childAge: string;
  proudMoment: string;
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
    childName: "Alvin",
    childAge: "5",
    proudMoment: "takes great care of his little sister and helps his parents around the house",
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
    childName: "Mia",
    childAge: "7",
    proudMoment: "loves drawing & baking cookies, and always shares with her friends",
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
    childName: "Leo",
    childAge: "4",
    proudMoment: "loves dinosaurs & trains, learned to ride his bike, and feeds the puppy",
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
  const sendMessage = useChatStore((s) => s.sendMessage);
  const setSelectedScene = useChatStore((s) => s.setSelectedScene);
  const isDrafting = useChatStore((s) => s.isDrafting);

  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const pricing = useCreditsStore((s) => s.pricing);
  const balanceCents = useCreditsStore((s) => s.balanceCents);

  const [childName, setChildName] = useState("");
  const [childAge, setChildAge] = useState("");
  const [proudMoment, setProudMoment] = useState("");
  const [quickScene, setQuickScene] = useState<SantaSceneId | null>(null);
  const [activePreview, setActivePreview] = useState<SampleVideoPreview | null>(null);

  const effectiveCreditCents = isAnonymous ? pricing.welcomeCreditCents : balanceCents;
  const free15sCount =
    pricing.price15sCents > 0 ? Math.floor(effectiveCreditCents / pricing.price15sCents) : 0;
  const showWelcomeGiftBanner = isAnonymous && free15sCount >= 1;

  const handleQuickSubmit = (e: FormEvent) => {
    e.preventDefault();
    const name = childName.trim();
    const facts = proudMoment.trim();
    if (!name || !facts || isDrafting) return;
    const agePart = childAge.trim() ? `, ${childAge.trim()} years old` : "";
    const prompt = `${name}${agePart} — ${facts}`;
    void sendMessage(prompt, quickScene ?? undefined);
  };

  const applyStarter = (example: StarterExample) => {
    setSelectedScene(example.sceneId);
    setQuickScene(example.sceneId);
    setChildName(example.childName);
    setChildAge(example.childAge);
    setProudMoment(example.proudMoment);
  };

  return (
    <div className="space-y-4 pl-0 sm:pl-11">
      {showWelcomeGiftBanner && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/12 via-amber-500/10 to-emerald-500/12 px-3.5 py-2.5 dark:border-emerald-400/30 dark:from-emerald-500/15 dark:via-amber-500/10 dark:to-emerald-500/15">
          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
            <Gift className="h-4 w-4" />
          </span>
          <div className="min-w-0 text-xs leading-snug">
            <div className="font-semibold text-emerald-900 dark:text-emerald-200">
              Holiday Welcome Gift: {formatCents(pricing.welcomeCreditCents)} FREE credit included!
            </div>
            <p className="mt-0.5 text-slate-700 dark:text-slate-300">
              {free15sCount >= 2
                ? `Make up to ${free15sCount} personalized 15s Santa videos (or one 30s video) completely FREE — no credit card required.`
                : "Make your first personalized 15s Santa video completely FREE — no credit card required."}
            </p>
          </div>
        </div>
      )}

      {/* 1-Tap Mobile Quick-Start Card */}
      <form
        onSubmit={handleQuickSubmit}
        className="rounded-2xl border border-amber-500/35 bg-white p-3.5 shadow-sm sm:p-4 dark:border-amber-400/25 dark:bg-slate-900/85"
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
            <Wand2 className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <span>Quick-Start Santa&apos;s Script (30 seconds)</span>
          </div>
          {free15sCount >= 1 && (
            <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              1st video FREE
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label
              htmlFor="quick-child-name"
              className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
            >
              Child&apos;s first name *
            </label>
            <input
              id="quick-child-name"
              type="text"
              required
              value={childName}
              onChange={(e) => setChildName(e.target.value)}
              placeholder="e.g. Emma"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400 dark:focus:bg-slate-950"
            />
          </div>
          <div>
            <label
              htmlFor="quick-child-age"
              className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
            >
              Age
            </label>
            <input
              id="quick-child-age"
              type="text"
              inputMode="numeric"
              value={childAge}
              onChange={(e) => setChildAge(e.target.value)}
              placeholder="e.g. 5"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400 dark:focus:bg-slate-950"
            />
          </div>
        </div>

        <div className="mt-2.5">
          <label
            htmlFor="quick-proud-moment"
            className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
          >
            Proud moment, hobby, or good deed *
          </label>
          <input
            id="quick-proud-moment"
            type="text"
            required
            value={proudMoment}
            onChange={(e) => setProudMoment(e.target.value)}
            placeholder="e.g. Learned to ride a bike & loves dinosaurs"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400 dark:focus:bg-slate-950"
          />
        </div>

        <button
          type="submit"
          disabled={isDrafting || !childName.trim() || !proudMoment.trim()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-red-900/25 transition hover:from-red-500 hover:to-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4" />
          <span>
            {free15sCount >= 1
              ? "Write Santa's Script (Free Preview)"
              : "Write Santa's Script"}
          </span>
        </button>
      </form>

      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
          <span>Watch a sample video on the right, or tap an example to pre-fill:</span>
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
                    videoId: example.sceneId,
                    source: "chat_starter",
                    title: example.sceneLabel,
                    videoUrl: example.sampleVideo,
                    posterUrl: example.thumbnail,
                    prompt: example.fullPrompt,
                    actionLabel: "Try this example",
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
      </div>

      <SampleVideoModal preview={activePreview} onClose={() => setActivePreview(null)} />
    </div>
  );
}
