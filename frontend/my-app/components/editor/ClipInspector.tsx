"use client";

import type { JSX } from 'react';
import { Link2, Link2Off, Lock, Unlock, AudioLines } from 'lucide-react';
import type { TimelineElement, TimelineTrack } from '@/lib/types/layers.types';
import { formatTime } from './utils';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const LABEL = 'text-[10px] font-semibold uppercase tracking-wide text-zinc-500';
const INPUT = 'w-full rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 outline-none focus:border-blue-500';
const ACTION =
  'flex items-center justify-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-40';

/**
 * The selected clip's settings: volume, fades, speed, opacity and, for text, its words; its lock;
 * and its link to its sound (detach a video clip's audio, or unlink the parts).
 * `onBegin` marks the start of one undo step (on focusing a control), and `onChange` applies
 * the changes made while it has focus without recording each one.
 */
export function ClipInspector({
  element,
  track,
  linkedCount,
  onBegin,
  onChange,
  onToggleLock,
  onDetachAudio,
  onUnlink,
}: {
  element: TimelineElement | null;
  track: TimelineTrack | null;
  /** How many clips are in the selected clip's linked group, itself included. */
  linkedCount: number;
  onBegin: () => void;
  onChange: (updates: Partial<TimelineElement>) => void;
  onToggleLock: () => void;
  onDetachAudio: () => void;
  onUnlink: () => void;
}): JSX.Element {
  if (!element || !track) {
    return (
      <aside className="flex w-60 shrink-0 flex-col gap-2 rounded-xl border border-zinc-800 bg-[#18181b] p-4">
        <p className="text-xs font-semibold text-zinc-300">Clip settings</p>
        <p className="text-xs leading-relaxed text-zinc-500">Select a clip to set its volume, fades, speed and opacity.</p>
      </aside>
    );
  }

  const hasSound = element.assetType === 'audio' || element.assetType === 'video';
  const isPicture = element.assetType !== 'audio';
  const canChangeSpeed = element.assetType === 'audio' || element.assetType === 'video';
  const maxFade = Math.max(0, Math.round((element.duration / 2) * 10) / 10);
  const locked = track.locked || element.locked;
  const linked = !!element.linkId && linkedCount > 1;

  const number = (value: string, max: number) => Math.max(0, Math.min(max, Number(value) || 0));

  return (
    <aside className="flex w-60 shrink-0 flex-col gap-3 overflow-y-auto rounded-xl border border-zinc-800 bg-[#18181b] p-4">
      <div>
        <p className="truncate text-xs font-semibold text-zinc-200" title={element.assetName}>{element.assetName}</p>
        <p className="text-[11px] text-zinc-500">
          {track.label} · {formatTime(element.startTime)} · {element.duration.toFixed(1)}s
        </p>
        {track.locked && <p className="mt-1 text-[11px] text-amber-400">This track is locked. Unlock it to change the clip.</p>}
        {linked && (
          <p className="mt-1 flex items-center gap-1 text-[11px] text-sky-300">
            <Link2 size={11} aria-hidden /> Linked to {linkedCount - 1} other clip{linkedCount === 2 ? '' : 's'}: they move and cut together. Hold Alt while trimming to trim one alone.
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onToggleLock}
          disabled={track.locked}
          className={ACTION}
          title={element.locked ? 'Let this clip be moved, cut and trimmed' : 'Keep this clip where it is'}
        >
          {element.locked ? <Unlock size={12} aria-hidden /> : <Lock size={12} aria-hidden />}
          {element.locked ? 'Unlock' : 'Lock'}
        </button>
        {linked ? (
          <button type="button" onClick={onUnlink} disabled={locked} className={ACTION} title="Let the picture and the sound move on their own">
            <Link2Off size={12} aria-hidden /> Unlink
          </button>
        ) : element.assetType === 'video' ? (
          <button
            type="button"
            onClick={onDetachAudio}
            disabled={locked}
            className={ACTION}
            title="Put this clip's sound on an audio track, linked to the picture, for J and L cuts"
          >
            <AudioLines size={12} aria-hidden /> Detach audio
          </button>
        ) : null}
      </div>

      <fieldset disabled={locked} className="flex flex-col gap-3 disabled:opacity-50">
        {element.assetType === 'text' && (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Text</span>
            <textarea
              rows={3}
              className={INPUT}
              value={element.textContent ?? element.text ?? ''}
              onFocus={onBegin}
              onChange={(e) => onChange({ textContent: e.target.value })}
            />
          </label>
        )}

        {hasSound && (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Volume · {Math.round(element.volume)}%</span>
            <input
              type="range" min={0} max={100} step={1}
              value={element.volume}
              onFocus={onBegin}
              onChange={(e) => onChange({ volume: Number(e.target.value) })}
              className="accent-blue-500"
            />
          </label>
        )}

        {isPicture && (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Opacity · {Math.round(element.opacity)}%</span>
            <input
              type="range" min={0} max={100} step={1}
              value={element.opacity}
              onFocus={onBegin}
              onChange={(e) => onChange({ opacity: Number(e.target.value) })}
              className="accent-blue-500"
            />
          </label>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Fade in (s)</span>
            <input
              type="number" min={0} max={maxFade} step={0.1}
              value={element.fadeIn}
              onFocus={onBegin}
              onChange={(e) => onChange({ fadeIn: number(e.target.value, maxFade) })}
              className={INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Fade out (s)</span>
            <input
              type="number" min={0} max={maxFade} step={0.1}
              value={element.fadeOut}
              onFocus={onBegin}
              onChange={(e) => onChange({ fadeOut: number(e.target.value, maxFade) })}
              className={INPUT}
            />
          </label>
        </div>

        {canChangeSpeed && (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Speed</span>
            <select
              value={element.speed}
              onFocus={onBegin}
              onChange={(e) => {
                const speed = Number(e.target.value);
                // Keep the same stretch of source: faster plays it in less time.
                onChange({ speed, duration: (element.duration * element.speed) / speed });
              }}
              className={INPUT}
            >
              {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
            </select>
          </label>
        )}
      </fieldset>
    </aside>
  );
}
