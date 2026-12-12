"use client";
import React, { useState, useSyncExternalStore } from 'react';
import { Info, Lightbulb, X } from 'lucide-react';
import type { ToolGuide } from '@/lib/workspace/tool-guides';
import { hideGuide, isGuideHidden } from '@/lib/workspace/guide-dismissal';
import GuideExample from './GuideExample';

/** Browser storage, or null where reading it throws (blocked site data). */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const noSubscription = () => () => {};

/**
 * A tool's guide above its form: the example, what it needs, a tip, and Hide.
 * Hidden guides stay hidden on this browser. Nothing renders on the server, so a
 * guide the person hid never flashes in on load.
 */
export default function ToolGuideStrip({ slug, title, guide }: { slug: string; title: string; guide: ToolGuide }) {
  const hiddenEarlier = useSyncExternalStore(noSubscription, () => isGuideHidden(browserStorage(), slug), () => true);
  const [hiddenNow, setHiddenNow] = useState(false);
  if (hiddenEarlier || hiddenNow) return null;

  return (
    <section
      aria-label={`${title} guide`}
      className="mb-5 flex flex-wrap items-center gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3 sm:flex-nowrap"
    >
      <GuideExample example={guide.example} icon={guide.icon} active sizes="160px" className="w-40 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <h2 className="text-sm font-bold text-white">{title}</h2>
          <p className="text-xs text-zinc-400">{guide.summary}</p>
        </div>
        <ul className="flex flex-wrap gap-1.5" aria-label="You need">
          {guide.needs.map((need) => (
            <li key={need} className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300">
              {need}
            </li>
          ))}
        </ul>
        <p className="flex gap-1.5 text-[11px] leading-snug text-zinc-400">
          <Lightbulb size={12} className="mt-px shrink-0 text-yellow-500/80" aria-hidden />
          {guide.tips[0]}
        </p>
        {guide.preview && (
          <p className="flex gap-1.5 text-[11px] leading-snug text-amber-300/90">
            <Info size={12} className="mt-px shrink-0" aria-hidden />
            {guide.preview}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => {
          hideGuide(browserStorage(), slug);
          setHiddenNow(true);
        }}
        aria-label={`Hide the ${title} guide`}
        title="Hide guide"
        className="self-start rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-white"
      >
        <X size={16} aria-hidden />
      </button>
    </section>
  );
}
