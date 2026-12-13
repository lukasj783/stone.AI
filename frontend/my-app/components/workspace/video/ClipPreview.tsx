"use client";

import { useEffect, useRef, useState, type JSX } from 'react';
import { Check, Copy, Download, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { clipFacts, makerName, timeAgo, type ClipInfo } from '@/lib/workspace/video-clips';

const ACTION =
  'flex h-7 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white';

/** Prompts longer than this get a More/Less switch; shorter ones fit in two lines. */
const LONG_PROMPT = 160;

/** Saves the clip as a file; opens it in a new tab when the browser cannot fetch it. */
async function downloadClip(clip: ClipInfo) {
  try {
    const response = await fetch(clip.url);
    if (!response.ok) throw new Error(String(response.status));
    const href = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement('a'), { href, download: `${clip.modelName.replace(/\W+/g, '-')}-${clip.id}.mp4` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  } catch {
    window.open(clip.url, '_blank', 'noopener');
  }
}

/** Model, settings, time, prompt and actions for one clip. */
function ClipDetails({ clip, onReuse }: { clip: ClipInfo; onReuse?: (clip: ClipInfo) => void }): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const maker = makerName(clip.model);
  const when = timeAgo(clip.createdAt);
  const facts = clipFacts(clip);
  const long = clip.prompt.length > LONG_PROMPT;

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(clip.prompt);
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard refused (no permission or not a secure page): nothing to show.
    }
  };

  return (
    <div className="flex gap-3 border-t border-zinc-900 px-4 py-3">
      {clip.sourceImageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- a Supabase URL, shown small
        <img src={clip.sourceImageUrl} alt="Start frame" className="h-12 w-12 shrink-0 rounded-lg border border-zinc-800 object-cover" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 text-[11px] leading-5 text-zinc-500">
            <span className="font-semibold text-zinc-100">{clip.modelName}</span>
            {maker && <span> · {maker}</span>}
            {facts.map((fact) => <span key={fact}> · {fact}</span>)}
            {when && <span> · {when}</span>}
          </p>
          <div className="flex shrink-0 gap-1.5">
            <button type="button" onClick={() => downloadClip(clip)} className={ACTION} title="Download this clip">
              <Download size={12} aria-hidden />Download
            </button>
            <button type="button" onClick={copyPrompt} disabled={!clip.prompt} className={cn(ACTION, 'disabled:cursor-not-allowed disabled:opacity-40')} title="Copy the prompt">
              {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
              {copied ? 'Copied' : 'Copy prompt'}
            </button>
            {onReuse && (
              <button type="button" onClick={() => onReuse(clip)} className={ACTION} title="Put this clip's prompt and settings back in the form">
                <RotateCcw size={12} aria-hidden />Reuse
              </button>
            )}
          </div>
        </div>
        {clip.prompt ? (
          <p className="text-[11px] leading-relaxed text-zinc-300">
            <span className={cn(!expanded && 'line-clamp-2')}>{clip.prompt}</span>
            {long && (
              <button type="button" onClick={() => setExpanded((open) => !open)} className="font-semibold text-zinc-500 hover:text-zinc-300">
                {expanded ? 'Less' : 'More'}
              </button>
            )}
          </p>
        ) : (
          <p className="text-[11px] italic text-zinc-600">No prompt</p>
        )}
      </div>
    </div>
  );
}

/**
 * The made clips of a Video tool: the chosen one in a large player, its details beneath, and
 * the others in a row to pick from. The player's height is capped so its details stay in view.
 */
export function ClipPreview({
  clips,
  selectedId,
  onSelect,
  onReuse,
}: {
  clips: readonly ClipInfo[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Puts a clip's prompt and settings back in the form; no Reuse button without it. */
  onReuse?: (clip: ClipInfo) => void;
}): JSX.Element | null {
  const clip = clips.find((item) => item.id === selectedId) ?? clips[0];
  if (!clip) return null;

  return (
    <div className="flex h-full flex-col">
      <div className="relative aspect-video max-h-[calc(100dvh-30rem)] min-h-56 w-full shrink-0 bg-black">
        <video key={clip.url} src={clip.url} controls autoPlay loop playsInline className="absolute inset-0 h-full w-full object-contain" />
      </div>

      <ClipDetails key={clip.id} clip={clip} onReuse={onReuse} />

      {clips.length > 1 && (
        <div className="border-t border-zinc-900 px-4 py-3">
          <ul aria-label="Recent clips" className="flex gap-2 overflow-x-auto pb-1">
            {clips.map((item) => {
              const selected = item.id === clip.id;
              return (
                <li key={item.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-pressed={selected}
                    aria-label={`Play ${item.modelName} clip${item.prompt ? `: ${item.prompt.slice(0, 60)}` : ''}`}
                    title={item.prompt || item.modelName}
                    className={cn(
                      'relative block aspect-video h-14 overflow-hidden rounded-lg border-2 bg-black transition-colors outline-none focus-visible:ring-2 focus-visible:ring-zinc-500',
                      selected ? 'border-blue-500' : 'border-zinc-800 opacity-70 hover:border-zinc-600 hover:opacity-100',
                    )}
                  >
                    {/* #t=0.1 shows a first frame as the thumbnail without playing the clip. */}
                    <video src={`${item.url}#t=0.1`} preload="metadata" muted playsInline tabIndex={-1} className="pointer-events-none h-full w-full object-cover" />
                    {/* The player is using this clip, and the browser may not load a second copy for the
                        thumbnail, so the label stands in for its frame. */}
                    {selected && (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[10px] font-bold uppercase tracking-wide text-white">
                        Playing
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
