"use client";

import React, { useMemo } from 'react';
import type { Song } from '@/lib/api/music-video';
import { cn } from '@/lib/utils';
import { SHOT_TYPES, shotType, shotsBySection, sungIn, type PlannedShot } from '@/lib/workspace/shot-plan';
import { formatSongTime, sectionNames, sectionType } from '@/lib/workspace/song-map';

interface ShotStripProps {
  shots: PlannedShot[];
  song: Song;
  time: number;
  selected: number;
  onSelect: (index: number) => void;
}

/** The whole song as blocks, one per shot, under the names of its sections. */
export function ShotStrip({ shots, song, time, selected, onSelect }: ShotStripProps) {
  const percent = (seconds: number) => `${(seconds / song.duration) * 100}%`;
  const names = sectionNames(song.sections);
  return (
    <div className="px-4 pb-3 pt-2">
      <div className="flex h-6 overflow-hidden text-[11px] font-semibold">
        {song.sections.map((section, index) => (
          <span key={section.id} className="truncate px-1 leading-6" style={{ width: percent(section.end - section.start), color: sectionType(section.label).color }} title={names[index]}>
            {names[index]}
          </span>
        ))}
      </div>
      <div className="relative flex h-12 overflow-hidden rounded-md bg-zinc-950">
        {shots.map((shot, index) => (
          // The list below has the same shots for the keyboard, so the strip stays out of the tab order.
          <button
            key={shot.id}
            type="button"
            tabIndex={-1}
            onClick={() => onSelect(index)}
            aria-label={`Shot ${index + 1}`}
            title={`${index + 1}. ${shot.description || 'Not described yet'}`}
            className={cn('h-full shrink-0 border-r border-zinc-950 hover:opacity-100', index === selected ? 'opacity-100 outline-2 -outline-offset-2 outline-white' : 'opacity-60', !shot.description && 'opacity-25')}
            style={{ width: percent(shot.end - shot.start), backgroundColor: shotType(shot.type).color }}
          />
        ))}
        <div aria-hidden className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-white" style={{ left: percent(Math.min(time, song.duration)) }} />
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
        {SHOT_TYPES.map((type) => (
          <li key={type.id} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: type.color }} />
            {type.name} {shots.filter((shot) => shot.type === type.id).length}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ShotListProps {
  shots: PlannedShot[];
  song: Song;
  /** The shot being played, or -1. */
  current: number;
  selected: number;
  onSelect: (index: number) => void;
}

/** Every shot in song order, under its section. Choosing one opens it beside the list. */
export const ShotList = React.memo(function ShotList({ shots, song, current, selected, onSelect }: ShotListProps) {
  const names = sectionNames(song.sections);
  const groups = useMemo(() => shotsBySection(shots, song.sections), [shots, song.sections]);
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/70">
      {groups.map((group) => (
        <div key={group.shots[0].id}>
          <h2 className="flex items-baseline gap-3 border-b border-zinc-800 px-4 pb-2 pt-4 text-sm font-semibold" style={{ color: sectionType(song.sections[group.section].label).color }}>
            {names[group.section]}
            <span className="text-xs font-normal text-zinc-500">{group.shots.length} shot{group.shots.length === 1 ? '' : 's'}</span>
          </h2>
          <ul className="divide-y divide-zinc-800/80">
            {group.shots.map((shot, offset) => {
              const index = group.first + offset;
              const sung = sungIn(shot, song.lyric_lines);
              return (
                <li key={shot.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(index)}
                    aria-pressed={index === selected}
                    className={cn(
                      'grid w-full grid-cols-[2rem_6.5rem_minmax(0,1fr)] gap-x-3 px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet-500',
                      index === selected ? 'bg-violet-500/10' : index === current ? 'bg-zinc-800/60' : 'hover:bg-zinc-800/40',
                    )}
                  >
                    <span className="font-mono text-sm tabular-nums text-zinc-500">{index + 1}</span>
                    <span>
                      <span className="block font-mono text-xs tabular-nums text-zinc-300">{formatSongTime(shot.start)}</span>
                      <span className="block font-mono text-xs tabular-nums text-zinc-500">{(shot.end - shot.start).toFixed(1)} s</span>
                      <span className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                        <span aria-hidden className="h-2 w-2 rounded-sm" style={{ backgroundColor: shotType(shot.type).color }} />{shotType(shot.type).name}
                      </span>
                    </span>
                    <span className="min-w-0">
                      <span className={cn('block text-sm leading-5', shot.description ? 'text-zinc-200' : 'text-amber-300')}>
                        {shot.description || 'Not described yet: say what this shot shows.'}
                      </span>
                      <span className="mt-1 block text-xs text-zinc-500">{[shot.place, shot.shot_size, shot.camera_motion].filter(Boolean).join(' · ')}</span>
                      {sung.length > 0 && <span className="mt-1 block truncate text-xs italic text-zinc-400">“{sung.join(' / ')}”</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
});
