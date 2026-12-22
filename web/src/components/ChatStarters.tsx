import { Gift, Play, Sparkles, Wand2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { formatCents, useCreditsStore } from "../store/useCreditsStore";
import type { SantaSceneId } from "../types";
import { trackQuickStartSubmit } from "../lib/analytics";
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

const PROUD_MOMENT_CHIPS: readonly string[] = [
  "Was kind this year",
  "Did well at school",
  "Learned to ride a bike",
  "Loves dinosaurs",
  "Helps around the house",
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
    if (!name || isDrafting) return;
    trackQuickStartSubmit({ hasProudMoment: Boolean(facts), hasAge: Boolean(childAge.trim()) });
    const agePart = childAge.trim() ? `, ${childAge.trim()} years old` : "";
    const prompt = facts
      ? `${name}${agePart} — ${facts}`
      : `${name}${agePart} — please write a warm, encouraging Santa message for them`;
    void sendMessage(prompt, quickScene ?? undefined);
  };

  const applyStarter = (example: StarterExample) => {
    setSelectedScene(example.sceneId);
    setQuickScene(example.sceneId);
    setChildName(example.childName);
    setChildAge(example.childAge);
    setProudMoment(example.proudMoment);
  };

  const applyChip = (chip: string) => {
    setProudMoment((prev) => {
      const current = prev.trim();
      if (!current) return chip;
      if (current.toLowerCase().includes(chip.toLowerCase())) return prev;
      return `${current}, ${chip.charAt(0).toLowerCase()}${chip.slice(1)}`;
    });
  };

  const openSample = (example: StarterExample) => {
    setActivePreview({
      videoId: example.sceneId,
      source: "chat_starter",
      title: example.sceneLabel,
      videoUrl: example.sampleVideo,
      posterUrl: example.thumbnail,
      prompt: example.fullPrompt,
      actionLabel: "Try this example",
      onAction: () => applyStarter(example),
    });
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
              {formatCents(pricing.welcomeCreditCents)} welcome credit included — no card required
            </div>
            <p className="mt-0.5 text-slate-700 dark:text-slate-300">
              {free15sCount >= 2
                ? `Your first ${free15sCount} personalized 15s Santa videos are free with welcome credit${
                    pricing.welcomeCreditCents >= pricing.price30sCents
                      ? " (or one 30s video)"
                      : ""
                  }. Extra 15s videos are ${formatCents(pricing.price15sCents)}.`
                : `Your first personalized 15s Santa video is free with welcome credit. Extra 15s videos are ${formatCents(pricing.price15sCents)}.`}
            </p>
          </div>
        </div>
      )}

      {/* Samples first: let a sample sell before the form asks for details */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
          <span>Tap a sample to watch — AI-generated Santa, personalized for your child:</span>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
          {STARTER_EXAMPLES.map((example) => (
            <div
              key={example.id}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs transition hover:border-amber-400/60 hover:shadow-md sm:p-2 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-amber-400/45 dark:hover:bg-white/[0.06]"
            >
              {/* Whole card plays the sample */}
              <button
                type="button"
                onClick={() => openSample(example)}
                aria-label={`Play ${example.sceneLabel} sample video`}
                title={`Play ${example.sceneLabel} sample video`}
                className="group flex w-full flex-col items-stretch gap-1.5 rounded-lg text-left"
              >
                <span className="relative block h-24 w-full shrink-0 overflow-hidden rounded-lg bg-slate-900 ring-1 ring-slate-200 transition group-hover:ring-2 group-hover:ring-amber-400 sm:h-36 dark:ring-white/15 dark:group-hover:ring-amber-400">
                  <video
                    src={example.sampleVideo}
                    poster={example.thumbnail}
                    preload="none"
                    muted
                    playsInline
                    className="pointer-events-none h-full w-full object-cover object-[center_20%] transition duration-300 group-hover:scale-[1.05]"
                  />
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 transition group-hover:bg-black/15">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white shadow-md backdrop-blur-xs transition group-hover:scale-110 group-hover:bg-red-600">
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                    </span>
                  </span>
                </span>
                <span className="min-w-0 px-0.5">
                  <span className="mb-0.5 block text-[11px] leading-tight font-semibold text-amber-700 sm:text-xs dark:text-amber-300">
                    {example.sceneLabel}
                    <span className="ml-1.5 hidden rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 sm:inline-block dark:bg-white/10 dark:text-slate-300">
                      Sample
                    </span>
                  </span>
                  <span className="hidden text-xs leading-snug text-slate-700 sm:line-clamp-2 dark:text-slate-200">
                    &ldquo;{example.shortPrompt}&rdquo;
                  </span>
                </span>
              </button>
              <div className="mt-1 hidden justify-end pr-1 sm:flex">
                <button
                  type="button"
                  disabled={isDrafting}
                  onClick={() => applyStarter(example)}
                  className="text-[11px] font-medium text-amber-700 underline-offset-2 transition hover:underline disabled:opacity-50 dark:text-amber-300"
                >
                  Use this example
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Quick-start form */}
      <form
        onSubmit={handleQuickSubmit}
        className="rounded-2xl border border-amber-500/35 bg-white p-3.5 shadow-sm sm:p-4 dark:border-amber-400/25 dark:bg-slate-900/85"
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
            <Wand2 className="h-4 w-4 text-red-600 dark:text-amber-400" />
            <span>Quick-start — takes about 30 seconds</span>
          </div>
          {free15sCount >= 1 && (
            <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              {free15sCount >= 2 ? `${free15sCount} free 15s videos` : "1st video FREE"}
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
            Proud moment, hobby, or good deed (optional)
          </label>
          <input
            id="quick-proud-moment"
            type="text"
            value={proudMoment}
            onChange={(e) => setProudMoment(e.target.value)}
            placeholder="e.g. Learned to ride a bike & loves dinosaurs"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-amber-400 dark:focus:bg-slate-950"
          />
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {PROUD_MOMENT_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => applyChip(chip)}
              className="rounded-full border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 dark:border-white/15 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-white/10"
            >
              {chip}
            </button>
          ))}
        </div>

        <button
          type="submit"
          disabled={isDrafting || !childName.trim()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-red-900/25 transition hover:from-red-500 hover:to-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4" />
          <span>
            {free15sCount >= 1 ? "Create my free Santa script" : "Create Santa's script"}
          </span>
        </button>
        <p className="mt-2 text-center text-[11px] leading-snug text-slate-500 dark:text-slate-400">
          Free to draft. Email only when you generate, so we can send the video. Your
          child&apos;s details are used only to make it.
        </p>
      </form>

      <SampleVideoModal preview={activePreview} onClose={() => setActivePreview(null)} />
    </div>
  );
}
