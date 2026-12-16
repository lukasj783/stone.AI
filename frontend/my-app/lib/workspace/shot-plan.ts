/**
 * Editing a music video's shot plan: where it cuts and what each shot shows.
 *
 * Shots cover the whole song without gaps, so a shot is defined by where it starts and ends
 * where the next one begins. The backend keeps the same rules (services/shot_cuts.py).
 */

import { nearest, sectionIndexAt, type LyricLine, type SongSection } from './song-map.ts'; // extension so `node --test` can load it

export type ShotType = 'performance' | 'dance' | 'story' | 'detail';

export interface PlannedShot {
  id: string;
  start: number;
  end: number;
  type: ShotType;
  /** What one still frame shows; empty until someone describes it. */
  description: string;
  shot_size: string;
  camera_angle: string;
  camera_motion: string;
  /** Names from the plan's lists. */
  characters: string[];
  place: string;
  objects: string[];
}

export interface PlannedEntity {
  name: string;
  description: string;
}

export interface PlannedCharacter extends PlannedEntity {
  role: 'main' | 'supporting' | 'extra';
}

export const SHOT_TYPES: readonly { id: ShotType; name: string; color: string }[] = [
  { id: 'performance', name: 'Performance', color: '#a78bfa' },
  { id: 'dance', name: 'Dance', color: '#f472b6' },
  { id: 'story', name: 'Story', color: '#38bdf8' },
  { id: 'detail', name: 'Detail', color: '#facc15' },
];

// Same lists as the backend's services/storyboard_shot_planner.py and music_video_planner.py.
export const SHOT_SIZES = [
  'extreme wide shot', 'wide shot', 'full shot', 'medium shot', 'medium close-up', 'close-up', 'extreme close-up',
  'two shot', 'over-the-shoulder shot', 'point-of-view shot', 'insert shot',
] as const;
export const CAMERA_ANGLES = ['eye level', 'low angle', 'high angle', 'overhead', 'dutch angle'] as const;
export const CAMERA_MOTIONS = [
  'static', 'slow push in', 'pull back', 'pan left', 'pan right', 'tilt up', 'tilt down', 'tracking shot', 'orbit',
  'handheld', 'crane up', 'crane down', 'whip pan',
] as const;

export const MIN_SHOT_SECONDS = 0.5;
/** The longest clip the video model makes. */
export const MAX_SHOT_SECONDS = 15;
const SLACK = 1e-6;

export const shotType = (id: ShotType) => SHOT_TYPES.find((type) => type.id === id) ?? SHOT_TYPES[2];

const millis = (seconds: number) => Math.round(seconds * 1000) / 1000;

const fits = (start: number, end: number) => end - start >= MIN_SHOT_SECONDS - SLACK && end - start <= MAX_SHOT_SECONDS + SLACK;

/** Sets every shot's end to the next one's start, and the last one's to the end of the song. */
function joined(shots: readonly PlannedShot[], duration: number): PlannedShot[] {
  return shots.map((shot, index) => ({ ...shot, start: index === 0 ? 0 : shot.start, end: shots[index + 1]?.start ?? duration }));
}

/** The shot on screen at `time`; the last one at the very end of the song. */
export function shotIndexAt(shots: readonly PlannedShot[], time: number): number {
  const index = shots.findIndex((shot) => time >= shot.start && time < shot.end);
  return index === -1 && shots.length && time >= shots[shots.length - 1].end ? shots.length - 1 : index;
}

/** True when the cut into shot `index` can be at `time` without a shot getting too short or too long. */
export function canMoveShotStart(shots: readonly PlannedShot[], index: number, time: number): boolean {
  if (index <= 0 || index >= shots.length) return false;
  return fits(shots[index - 1].start, time) && fits(time, shots[index].end);
}

export function moveShotStart(shots: readonly PlannedShot[], index: number, time: number, duration: number): PlannedShot[] {
  if (!canMoveShotStart(shots, index, time)) return [...shots];
  return joined(shots.map((shot, i) => (i === index ? { ...shot, start: millis(time) } : shot)), duration);
}

/**
 * Where to cut a shot in two: on the beat closest to the playhead when it is inside the shot,
 * else closest to its middle. Null when the shot is too short to cut.
 */
export function splitPoint(shot: PlannedShot, time: number, beats: readonly number[]): number | null {
  if (shot.end - shot.start < 2 * MIN_SHOT_SECONDS) return null;
  const inside = (point: number) => point - shot.start >= MIN_SHOT_SECONDS - SLACK && shot.end - point >= MIN_SHOT_SECONDS - SLACK;
  const wanted = inside(time) ? time : (shot.start + shot.end) / 2;
  return nearest(beats.filter(inside), wanted) ?? wanted;
}

/** Cuts a shot in two at `time`; the second half starts as a copy of the first. */
export function splitShot(shots: readonly PlannedShot[], index: number, time: number, newId: string, duration: number): PlannedShot[] {
  const shot = shots[index];
  if (!shot || !fits(shot.start, time) || !fits(time, shot.end)) return [...shots];
  return joined([...shots.slice(0, index + 1), { ...shot, id: newId, start: millis(time) }, ...shots.slice(index + 1)], duration);
}

export function canJoinNext(shots: readonly PlannedShot[], index: number): boolean {
  return index >= 0 && index < shots.length - 1 && fits(shots[index].start, shots[index + 1].end);
}

/** Lets a shot run on over the next one, which is removed. */
export function joinNext(shots: readonly PlannedShot[], index: number, duration: number): PlannedShot[] {
  if (!canJoinNext(shots, index)) return [...shots];
  return joined(shots.filter((_, i) => i !== index + 1), duration);
}

/** The shots of every section, in song order; a section no shot starts in is left out. */
export function shotsBySection(shots: readonly PlannedShot[], sections: readonly SongSection[]): { section: number; first: number; shots: PlannedShot[] }[] {
  const groups: { section: number; first: number; shots: PlannedShot[] }[] = [];
  shots.forEach((shot, index) => {
    const section = sectionIndexAt(sections, shot.start + 0.001);
    const last = groups[groups.length - 1];
    if (last && last.section === section) last.shots.push(shot);
    else groups.push({ section, first: index, shots: [shot] });
  });
  return groups;
}

/** The lyric lines heard during a shot, also when they began before it. */
export function sungIn(shot: Pick<PlannedShot, 'start' | 'end'>, lines: readonly LyricLine[]): string[] {
  return lines
    .filter(({ start, end }) => start !== null && end !== null
      && Math.min(end, shot.end) - Math.max(start, shot.start) >= Math.min(0.3, (end - start) / 2))
    .map((line) => line.text);
}

/** The shots with a renamed person, place or object under its new name. */
export function renamedInShots(shots: readonly PlannedShot[], group: 'characters' | 'places' | 'objects', from: string, to: string): PlannedShot[] {
  return shots.map((shot) => {
    if (group === 'places') return shot.place === from ? { ...shot, place: to } : shot;
    return shot[group].includes(from) ? { ...shot, [group]: shot[group].map((name) => (name === from ? to : name)) } : shot;
  });
}

/** How names are compared: the backend treats "Asha" and "ASHA" as one person. */
export const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
