"use client";
import React from 'react';
import { Info, Lightbulb } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ToolGuide } from '@/lib/workspace/tool-guides';
import GuideExample from './GuideExample';

export { GUIDE_ICONS } from './GuideExample';

/** The amber note on tools that don't produce real results yet. */
function PreviewNote({ text }: { text: string }) {
  return (
    <p className="flex gap-1.5 text-[11px] leading-snug text-amber-300/90">
      <Info size={12} className="mt-px shrink-0" aria-hidden />
      {text}
    </p>
  );
}

/**
 * A tool's guide: what it does, what it needs and what it gives.
 * `full` is the tab's hover card; `compact` is one row of the Edit menu.
 */
export default function ToolGuideCard({
  title,
  guide,
  variant,
  active = true,
  id,
  className,
  ...rest
}: {
  title: string;
  guide: ToolGuide;
  variant: 'full' | 'compact';
  /** The card is showing, so its clip may play. */
  active?: boolean;
  id?: string;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title' | 'id' | 'className'>) {
  if (variant === 'compact') {
    return (
      <div id={id} className={cn('flex items-start gap-3', className)} {...rest}>
        <GuideExample
          example={guide.example}
          icon={guide.icon}
          active={false}
          allowClip={false}
          sizes="56px"
          className="w-14 shrink-0 rounded-md"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-bold text-white">{title}</p>
          <p className="text-xs font-medium leading-snug text-zinc-400">{guide.summary}</p>
          {guide.preview && <PreviewNote text={guide.preview} />}
        </div>
      </div>
    );
  }

  return (
    <div
      id={id}
      className={cn('overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 text-left shadow-xl shadow-black/50', className)}
      {...rest}
    >
      <GuideExample example={guide.example} icon={guide.icon} active={active} sizes="320px" />
      <div className="space-y-3 p-4">
        <div className="space-y-1">
          <p className="text-sm font-bold text-white">{title}</p>
          <p className="text-xs leading-snug text-zinc-400">{guide.summary}</p>
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">You need</p>
          <ul className="list-disc space-y-0.5 pl-4 text-xs text-zinc-300">
            {guide.needs.map((need) => <li key={need}>{need}</li>)}
          </ul>
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">You get</p>
          <p className="text-xs text-zinc-300">{guide.gives}</p>
        </div>
        <ul className="space-y-1">
          {guide.tips.map((tip) => (
            <li key={tip} className="flex gap-1.5 text-[11px] leading-snug text-zinc-400">
              <Lightbulb size={12} className="mt-px shrink-0 text-yellow-500/80" aria-hidden />
              {tip}
            </li>
          ))}
        </ul>
        {guide.preview && <PreviewNote text={guide.preview} />}
      </div>
    </div>
  );
}
