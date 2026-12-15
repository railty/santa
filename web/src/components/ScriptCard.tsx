import { Check, Clapperboard, Pencil, Shuffle, Sparkles } from "lucide-react";
import { useState } from "react";
import {
  SANTA_SCENES,
  getSantaSceneOption,
  isValidSceneSelection,
} from "../lib/scenes";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { formatCents, useCreditsStore } from "../store/useCreditsStore";
import { useUiStore } from "../store/useUiStore";
import type { SantaSceneSelection, SantaScriptDraft } from "../types";

interface ScriptCardProps {
  messageId: string;
  script: SantaScriptDraft;
}

export function ScriptCard({ messageId, script }: ScriptCardProps) {
  const chatDurationMode = useChatStore((s) => s.durationMode);
  const chatSelectedScene = useChatStore((s) => s.selectedScene);
  const defaultScene = useUiStore((s) => s.defaultScene);
  const effectiveDuration = script.durationMode ?? chatDurationMode;
  const effectiveScene: SantaSceneSelection =
    script.sceneId ??
    (chatSelectedScene && chatSelectedScene !== "random"
      ? chatSelectedScene
      : defaultScene);
  const selectedSceneOption = getSantaSceneOption(effectiveScene);
  const activeJobId = useChatStore((s) => s.activeJobId);
  const updateScriptLines = useChatStore((s) => s.updateScriptLines);
  const updateScriptScene = useChatStore((s) => s.updateScriptScene);
  const generateVideo = useChatStore((s) => s.generateVideo);

  const authEnabled = useAuthStore((s) => s.enabled);
  const isAnonymous = useAuthStore((s) => s.isAnonymous);
  const openUpgradeModal = useAuthStore((s) => s.openUpgradeModal);

  const balanceCents = useCreditsStore((s) => s.balanceCents);
  const creditsLoaded = useCreditsStore((s) => s.loaded);
  const pricing = useCreditsStore((s) => s.pricing);
  const openCreditsModal = useCreditsStore((s) => s.openCreditsModal);

  const costCents =
    effectiveDuration === "15s" ? pricing.price15sCents : pricing.price30sCents;

  const handleGenerateClick = () => {
    const scriptWithScene: SantaScriptDraft = {
      ...script,
      sceneId: effectiveScene,
    };
    if (authEnabled && isAnonymous) {
      openUpgradeModal(scriptWithScene);
      return;
    }
    if (creditsLoaded && balanceCents < costCents) {
      openCreditsModal({
        neededCents: costCents,
        durationMode: effectiveDuration,
        script: scriptWithScene,
      });
      return;
    }
    void generateVideo(scriptWithScene);
  };

  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(script.childName);
  const [draftLines, setDraftLines] = useState(script.lines);

  const handleSaveEdit = () => {
    const cleaned = draftLines.map((l) => l.trim()).filter(Boolean);
    if (cleaned.length > 0 && draftName.trim()) {
      updateScriptLines(messageId, cleaned, draftName.trim());
    }
    setIsEditing(false);
  };

  return (
    <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-50/50 p-4 shadow-inner dark:border-amber-400/25 dark:bg-slate-900/90">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            Santa&apos;s Script for {script.childName}
          </span>
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-white/10 dark:text-slate-300">
            {effectiveDuration}
          </span>
        </div>

        {!isEditing ? (
          <button
            type="button"
            onClick={() => {
              setDraftName(script.childName);
              setDraftLines(script.lines);
              setIsEditing(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-600 transition hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSaveEdit}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/90 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-emerald-500"
          >
            <Check className="h-3.5 w-3.5" />
            Save
          </button>
        )}
      </div>

      {isEditing ? (
        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] text-slate-600 dark:text-slate-400">
              Child&apos;s Name
            </label>
            <input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:focus:border-amber-400"
            />
          </div>
          {draftLines.map((line, idx) => (
            <div key={idx}>
              <label className="mb-1 block text-[11px] text-slate-600 dark:text-slate-400">
                Line {idx + 1}
              </label>
              <textarea
                rows={2}
                value={line}
                onChange={(e) => {
                  const next = [...draftLines];
                  next[idx] = e.target.value;
                  setDraftLines(next);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-white/15 dark:bg-slate-950 dark:text-white dark:focus:border-amber-400"
              />
            </div>
          ))}
        </div>
      ) : (
        <ol className="space-y-2 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
          {script.lines.map((line, idx) => (
            <li key={idx} className="flex gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-[11px] font-semibold text-red-700 dark:bg-red-500/20 dark:text-red-300">
                {idx + 1}
              </span>
              <span>&ldquo;{line}&rdquo;</span>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-3.5 flex flex-wrap items-center gap-2.5 rounded-lg border border-amber-500/20 bg-white/60 px-3 py-2 dark:border-white/10 dark:bg-slate-950/60">
        {selectedSceneOption ? (
          <img
            src={selectedSceneOption.thumbnail}
            alt={selectedSceneOption.title}
            className="h-8 w-8 shrink-0 rounded-md border border-slate-300 object-cover object-top dark:border-white/15"
          />
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-amber-500/10 text-amber-700 dark:border-white/15 dark:bg-amber-400/10 dark:text-amber-300">
            <Shuffle className="h-4 w-4" />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <label
            htmlFor={`scene-select-${messageId}`}
            className="text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Scene
          </label>
          <select
            id={`scene-select-${messageId}`}
            value={effectiveScene}
            disabled={Boolean(activeJobId)}
            onChange={(e) => {
              const val = e.target.value;
              if (isValidSceneSelection(val)) {
                updateScriptScene(messageId, val);
              }
            }}
            className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 transition hover:border-amber-500/70 focus:border-amber-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-amber-400/60 dark:focus:border-amber-400"
          >
            <option value="random">Surprise Me (Random)</option>
            {SANTA_SCENES.map((scene) => (
              <option key={scene.id} value={scene.id}>
                {scene.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/20 pt-3 dark:border-white/10">
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Reply in chat to tweak, or film when ready.
        </span>
        <button
          type="button"
          disabled={Boolean(activeJobId) || isEditing}
          onClick={handleGenerateClick}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-red-900/25 transition hover:from-red-500 hover:to-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Clapperboard className="h-4 w-4" />
          {activeJobId
            ? "Filming in progress..."
            : `Generate ${effectiveDuration} Video · ${formatCents(costCents)}`}
        </button>
      </div>
    </div>
  );
}
