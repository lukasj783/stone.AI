"use client";

import React, { useMemo, useRef, useState } from 'react';
import { Pause, Play, Scissors, Trash2 } from 'lucide-react';
import type { Song } from '@/lib/api/music-video';
import { cn } from '@/lib/utils';
import {
  SECTION_TYPES,
  barsIn,
  canSplitAt,
  formatSongTime,
  moveSectionStart,
  relabelSection,
  removeSection,
  sectionIndexAt,
  sectionNames,
  sectionType,
  snapToBeat,
  splitSections,
  stepPoint,
  type SongSection,
} from '@/lib/workspace/song-map';

/** A dragged boundary snaps to a bar within this many pixels, and to a beat within half of it. */
const SNAP_PIXELS = 14;
/** With more bars than this, only every fourth is drawn. */
const MAX_BAR_LINES = 160;
const WAVE_HEIGHT = 100;

interface SongMapProps {
  song: Song;
  time: number;
  isPlaying: boolean;
  onToggle: () => void;
  onSeek: (time: number) => void;
  onSectionsChange: (sections: SongSection[]) => void;
  onTempoChange: (tempo: { bpm?: number; beat_offset?: number }) => void;
  disabled: boolean;
}

/** The song as a waveform cut into its sections, with the beat it is cut on. */
export function SongMap({ song, time, isPlaying, onToggle, onSeek, onSectionsChange, onTempoChange, disabled }: SongMapProps) {
  const { duration, beats, downbeats, peaks } = song;
  const waveRef = useRef<HTMLDivElement>(null);
  // Sections while a boundary is being dragged; saved when it is let go.
  const [dragged, setDragged] = useState<SongSection[] | null>(null);
  const sections = dragged ?? song.sections;
  const names = sectionNames(sections);
  const current = sectionIndexAt(sections, time);
  const percent = (seconds: number) => `${(seconds / duration) * 100}%`;

  const barLines = useMemo(() => {
    const step = downbeats.length > MAX_BAR_LINES ? 4 : 1;
    return downbeats.filter((_, index) => index % step === 0).map((bar) => `M${(bar / duration) * peaks.length} 0V${WAVE_HEIGHT}`).join('');
  }, [downbeats, duration, peaks.length]);

  function timeAt(clientX: number): number {
    const box = waveRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return 0;
    return Math.min(duration, Math.max(0, ((clientX - box.left) / box.width) * duration));
  }

  function dragBoundary(event: React.PointerEvent, index: number) {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const reach = (SNAP_PIXELS / (waveRef.current?.clientWidth || 1)) * duration;
    const before = song.sections;
    let moved = before;
    const onMove = (move: PointerEvent) => {
      moved = moveSectionStart(before, index, snapToBeat(timeAt(move.clientX), beats, downbeats, reach), duration);
      setDragged(moved);
    };
    const stop = (save: boolean) => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onCancel);
      setDragged(null);
      if (save && moved !== before) onSectionsChange(moved);
    };
    const onUp = () => stop(true);
    const onCancel = () => stop(false);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
  }

  function nudgeBoundary(event: React.KeyboardEvent, index: number) {
    if (disabled || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const next = stepPoint(event.shiftKey ? downbeats : beats, sections[index].start, event.key === 'ArrowRight' ? 1 : -1);
    onSectionsChange(moveSectionStart(sections, index, next, duration));
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/70">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-zinc-800 px-4 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-600 text-white hover:bg-violet-500"
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </button>
        <p className="w-36 font-mono text-sm tabular-nums text-zinc-200">
          {formatSongTime(time)} <span className="text-zinc-500">/ {formatSongTime(duration)}</span>
        </p>
        <TempoControls key={`${song.bpm}`} song={song} time={time} onTempoChange={onTempoChange} disabled={disabled} />
        <button
          type="button"
          onClick={() => onSectionsChange(splitSections(sections, snapToBeat(time, beats, downbeats, 0.5), crypto.randomUUID(), duration))}
          disabled={disabled || !canSplitAt(sections, time)}
          title="Cut the current section in two at the playhead"
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-700 px-3 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
        >
          <Scissors className="h-3.5 w-3.5" />Split here
        </button>
      </div>

      <div className="px-4 pb-4 pt-3">
        <div className="flex h-6 overflow-hidden text-[11px] font-semibold">
          {sections.map((section, index) => (
            <span
              key={section.id}
              className="truncate px-1.5 leading-6"
              style={{ width: percent(section.end - section.start), color: sectionType(section.label).color }}
              title={names[index]}
            >
              {names[index]}
            </span>
          ))}
        </div>

        <div
          ref={waveRef}
          className="relative h-32 cursor-pointer touch-none select-none rounded-md bg-zinc-950"
          onPointerDown={(event) => { if (event.button === 0) onSeek(timeAt(event.clientX)); }}
        >
          {sections.map((section) => (
            <div
              key={section.id}
              aria-hidden
              className="absolute inset-y-0"
              style={{ left: percent(section.start), width: percent(section.end - section.start), backgroundColor: `${sectionType(section.label).color}14` }}
            />
          ))}
          <svg aria-hidden viewBox={`0 0 ${peaks.length} ${WAVE_HEIGHT}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
            <path d={barLines} stroke="#52525b" strokeOpacity={0.45} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            {sections.map((section) => (
              <path key={section.id} d={wavePath(peaks, section, duration)} fill={sectionType(section.label).color} fillOpacity={0.75} />
            ))}
          </svg>
          {sections.slice(1).map((section, offset) => {
            const index = offset + 1;
            return (
              <div
                key={section.id}
                role="slider"
                tabIndex={disabled ? -1 : 0}
                aria-label={`Start of ${names[index]}`}
                aria-valuemin={0}
                aria-valuemax={duration}
                aria-valuenow={section.start}
                aria-valuetext={formatSongTime(section.start)}
                aria-disabled={disabled}
                onPointerDown={(event) => dragBoundary(event, index)}
                onKeyDown={(event) => nudgeBoundary(event, index)}
                className={cn('group absolute inset-y-0 z-10 flex w-3 -translate-x-1/2 justify-center focus:outline-none', disabled ? 'cursor-default' : 'cursor-ew-resize')}
                style={{ left: percent(section.start) }}
              >
                <span className="h-full w-0.5 bg-zinc-200/70 group-hover:w-1 group-hover:bg-white group-focus-visible:w-1 group-focus-visible:bg-violet-300" />
              </div>
            );
          })}
          <div aria-hidden className="pointer-events-none absolute inset-y-0 z-20 w-px bg-white" style={{ left: percent(Math.min(time, duration)) }}>
            <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-white" />
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-500">Drag a white line to move where a section starts; it sticks to the beat. Arrow keys move it a beat, with Shift a bar.</p>

        <ul className="mt-4 divide-y divide-zinc-800/80 border-t border-zinc-800/80">
          {sections.map((section, index) => {
            const type = sectionType(section.label);
            const bars = barsIn(section, song.bpm);
            return (
              <li key={section.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 px-2 py-2 text-sm', index === current && 'bg-zinc-800/50')}>
                <button
                  type="button"
                  onClick={() => onSeek(section.start)}
                  className="w-32 text-left font-mono text-xs tabular-nums text-zinc-400 hover:text-zinc-100"
                  title={`Go to ${names[index]}`}
                >
                  {formatSongTime(section.start)} – {formatSongTime(section.end)}
                </button>
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: type.color }} aria-hidden />
                <select
                  value={type.id}
                  disabled={disabled}
                  aria-label={`Type of ${names[index]}`}
                  onChange={(event) => onSectionsChange(relabelSection(sections, section.id, event.target.value))}
                  className="h-8 w-36 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-sm text-zinc-100 disabled:opacity-60"
                >
                  {SECTION_TYPES.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
                <span className="w-16 text-xs text-zinc-500">{bars === null ? '' : `${bars} bar${bars === 1 ? '' : 's'}`}</span>
                <span className="flex min-w-32 flex-1 items-center gap-2 text-xs text-zinc-500">
                  Energy
                  <span className="h-1.5 max-w-48 flex-1 overflow-hidden rounded-full bg-zinc-800">
                    <span className="block h-full rounded-full bg-zinc-300" style={{ width: `${Math.round(section.energy * 100)}%` }} />
                  </span>
                  <span className="w-8 tabular-nums">{Math.round(section.energy * 100)}%</span>
                </span>
                <button
                  type="button"
                  onClick={() => onSectionsChange(removeSection(sections, section.id, duration))}
                  disabled={disabled || sections.length === 1}
                  aria-label={`Remove ${names[index]}`}
                  title="Remove: the neighbouring section takes over its time"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-800 hover:text-rose-300 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** The waveform's bars between a section's start and end, mirrored around the middle. */
function wavePath(peaks: readonly number[], section: SongSection, duration: number): string {
  const first = Math.round((section.start / duration) * peaks.length);
  const last = Math.round((section.end / duration) * peaks.length);
  let path = '';
  for (let x = first; x < last; x++) {
    const half = Math.max(0.5, peaks[x] * (WAVE_HEIGHT / 2 - 4));
    path += `M${x} ${WAVE_HEIGHT / 2 - half}h0.7v${half * 2}h-0.7z`;
  }
  return path;
}

function TempoControls({ song, time, onTempoChange, disabled }: Pick<SongMapProps, 'song' | 'time' | 'onTempoChange' | 'disabled'>) {
  const [draft, setDraft] = useState(song.bpm ? String(song.bpm) : '');
  const button = 'h-8 rounded-md border border-zinc-800 px-2 text-xs text-zinc-300 hover:border-zinc-600 disabled:opacity-40';

  function commit() {
    const bpm = Number(draft);
    if (bpm >= 40 && bpm <= 240) {
      if (bpm !== song.bpm) onTempoChange({ bpm });
    } else {
      setDraft(song.bpm ? String(song.bpm) : '');
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <label className="flex items-center gap-2 text-xs text-zinc-500">
        BPM
        <input
          type="number"
          min={40}
          max={240}
          step={0.1}
          value={draft}
          disabled={disabled}
          placeholder="–"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
          className="h-8 w-20 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-sm tabular-nums text-zinc-100"
        />
      </label>
      <button type="button" className={button} title="The beat was counted twice as fast" disabled={disabled || !song.bpm || song.bpm / 2 < 40} onClick={() => song.bpm && onTempoChange({ bpm: song.bpm / 2 })}>÷2</button>
      <button type="button" className={button} title="The beat was counted half as fast" disabled={disabled || !song.bpm || song.bpm * 2 > 240} onClick={() => song.bpm && onTempoChange({ bpm: song.bpm * 2 })}>×2</button>
      <button
        type="button"
        className={button}
        title="Put the first beat of a bar at the playhead"
        disabled={disabled || !song.bpm}
        onClick={() => {
          if (!song.bpm) return;
          // The same bar line, counted back to the first bar of the song.
          const bar = 240 / song.bpm;
          onTempoChange({ beat_offset: Math.round((time % bar) * 1000) / 1000 });
        }}
      >
        Bar starts here
      </button>
    </div>
  );
}
