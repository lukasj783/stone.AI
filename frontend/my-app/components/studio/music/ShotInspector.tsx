"use client";

import React from 'react';
import { ChevronLeft, ChevronRight, Combine, Scissors } from 'lucide-react';
import type { ShotPlan, Song } from '@/lib/api/music-video';
import { cn } from '@/lib/utils';
import {
  CAMERA_ANGLES,
  CAMERA_MOTIONS,
  MAX_SHOT_SECONDS,
  SHOT_SIZES,
  SHOT_TYPES,
  canJoinNext,
  canMoveShotStart,
  joinNext,
  moveShotStart,
  splitPoint,
  splitShot,
  sungIn,
  type PlannedShot,
} from '@/lib/workspace/shot-plan';
import { formatSongTime, sectionIndexAt, sectionNames, stepPoint } from '@/lib/workspace/song-map';
import { EditableText } from './EditableText';

interface ShotInspectorProps {
  plan: ShotPlan;
  song: Song;
  index: number;
  time: number;
  disabled: boolean;
  onShotsChange: (shots: PlannedShot[]) => void;
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One shot: where it cuts, what it shows, who is in it and how it is filmed. */
export function ShotInspector({ plan, song, index, time, disabled, onShotsChange }: ShotInspectorProps) {
  const { shots } = plan;
  const shot = shots[index];
  const { beats, duration } = song;
  const section = sectionIndexAt(song.sections, shot.start + 0.001);
  const sung = sungIn(shot, song.lyric_lines);
  const earlier = stepPoint(beats, shot.start, -1);
  const later = stepPoint(beats, shot.start, 1);
  const cut = splitPoint(shot, time, beats);

  const change = (changes: Partial<PlannedShot>) => onShotsChange(shots.map((item, i) => (i === index ? { ...item, ...changes } : item)));
  const toggled = (names: string[], name: string) => (names.includes(name) ? names.filter((item) => item !== name) : [...names, name]);

  return (
    <aside aria-label={`Shot ${index + 1}`} className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
      <div>
        <h2 className="text-base font-semibold text-zinc-100">Shot {index + 1} <span className="font-normal text-zinc-500">· {sectionNames(song.sections)[section]}</span></h2>
        <p className="font-mono text-xs tabular-nums text-zinc-400">
          {formatSongTime(shot.start)} – {formatSongTime(shot.end)} · {(shot.end - shot.start).toFixed(1)} s
        </p>
        {sung.length > 0 && <p className="mt-1.5 text-sm italic text-zinc-300">“{sung.join(' / ')}”</p>}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Tool label="Start a beat earlier" disabled={disabled || !canMoveShotStart(shots, index, earlier)} onClick={() => onShotsChange(moveShotStart(shots, index, earlier, duration))}>
          <ChevronLeft className="h-3.5 w-3.5" />Earlier
        </Tool>
        <Tool label="Start a beat later" disabled={disabled || !canMoveShotStart(shots, index, later)} onClick={() => onShotsChange(moveShotStart(shots, index, later, duration))}>
          Later<ChevronRight className="h-3.5 w-3.5" />
        </Tool>
        <Tool
          label="Cut this shot in two, at the playhead when it is inside the shot"
          disabled={disabled || cut === null}
          onClick={() => { if (cut !== null) onShotsChange(splitShot(shots, index, cut, crypto.randomUUID(), duration)); }}
        >
          <Scissors className="h-3.5 w-3.5" />Split
        </Tool>
        <Tool
          label={index < shots.length - 1 && !canJoinNext(shots, index) ? `Together they would be longer than ${MAX_SHOT_SECONDS} seconds, the longest clip the video model makes` : 'Let this shot run on over the next one'}
          disabled={disabled || !canJoinNext(shots, index)}
          onClick={() => onShotsChange(joinNext(shots, index, duration))}
        >
          <Combine className="h-3.5 w-3.5" />Join next
        </Tool>
      </div>

      <fieldset disabled={disabled}>
        <legend className="text-xs font-medium text-zinc-400">Type</legend>
        <div className="mt-1 grid grid-cols-2 gap-1.5">
          {SHOT_TYPES.map((type) => (
            <button
              key={type.id}
              type="button"
              aria-pressed={shot.type === type.id}
              onClick={() => change({ type: type.id })}
              className={cn('flex h-8 items-center gap-2 rounded-md border px-2.5 text-sm', shot.type === type.id ? 'border-zinc-500 bg-zinc-800 text-zinc-50' : 'border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200')}
            >
              <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: type.color }} />{type.name}
            </button>
          ))}
        </div>
      </fieldset>

      <EditableText
        label="What we see"
        value={shot.description}
        rows={5}
        disabled={disabled}
        canBeEmpty
        placeholder="Who is in the picture, where, what they do, and the light"
        onSave={(description) => change({ description })}
      />

      <Choice label="Place" value={shot.place} options={plan.places.map((place) => place.name)} empty="Nowhere in particular" disabled={disabled} onChange={(place) => change({ place })} />
      <Names label="Who is in it" names={plan.characters.map((character) => character.name)} chosen={shot.characters} disabled={disabled} onToggle={(name) => change({ characters: toggled(shot.characters, name) })} />
      <Names label="Objects" names={plan.objects.map((object) => object.name)} chosen={shot.objects} disabled={disabled} onToggle={(name) => change({ objects: toggled(shot.objects, name) })} />

      <div className="grid grid-cols-2 gap-3">
        <Choice label="Shot size" value={shot.shot_size} options={SHOT_SIZES} disabled={disabled} onChange={(size) => change({ shot_size: size })} />
        <Choice label="Angle" value={shot.camera_angle} options={CAMERA_ANGLES} disabled={disabled} onChange={(angle) => change({ camera_angle: angle })} />
        <Choice label="Camera movement" value={shot.camera_motion} options={CAMERA_MOTIONS} disabled={disabled} onChange={(motion) => change({ camera_motion: motion })} />
      </div>
    </aside>
  );
}

function Tool({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-700 px-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-35"
    >
      {children}
    </button>
  );
}

interface ChoiceProps {
  label: string;
  value: string;
  options: readonly string[];
  /** Offers no value, under this name. */
  empty?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

function Choice({ label, value, options, empty, disabled, onChange }: ChoiceProps) {
  return (
    <label className="block text-xs font-medium text-zinc-400">
      {label}
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 h-9 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 text-sm font-normal text-zinc-100 disabled:opacity-60"
      >
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((option) => <option key={option} value={option}>{capitalised(option)}</option>)}
      </select>
    </label>
  );
}

function Names({ label, names, chosen, disabled, onToggle }: { label: string; names: string[]; chosen: string[]; disabled: boolean; onToggle: (name: string) => void }) {
  if (names.length === 0) return null;
  return (
    <fieldset disabled={disabled}>
      <legend className="text-xs font-medium text-zinc-400">{label}</legend>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {names.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={chosen.includes(name)}
            onClick={() => onToggle(name)}
            className={cn('max-w-full truncate rounded-md border px-2.5 py-1 text-sm', chosen.includes(name) ? 'border-violet-500/60 bg-violet-500/15 text-violet-100' : 'border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200')}
          >
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
