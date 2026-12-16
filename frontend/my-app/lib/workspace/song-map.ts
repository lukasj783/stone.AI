/**
 * Editing a song map: its sections (intro, verse, chorus…) and the times of its lyric lines.
 *
 * Sections cover the whole song without gaps, so a section is defined by where it starts and
 * ends where the next one begins. The backend keeps the same rule (services/song_sections.py).
 */

export interface SongSection {
  id: string;
  label: string;
  start: number;
  end: number;
  /** Average loudness, 0 to 1. */
  energy: number;
}

export interface LyricLine {
  text: string;
  section: string | null;
  start: number | null;
  end: number | null;
  /** False when the time is a guess (or missing) because the line wasn't heard. */
  timed: boolean;
}

/** Same ids as SECTION_LABELS in the backend's services/song_sections.py. */
export const SECTION_TYPES = [
  { id: 'intro', name: 'Intro', color: '#38bdf8' },
  { id: 'verse', name: 'Verse', color: '#a78bfa' },
  { id: 'pre-chorus', name: 'Pre-chorus', color: '#fb923c' },
  { id: 'chorus', name: 'Chorus', color: '#f472b6' },
  { id: 'bridge', name: 'Bridge', color: '#34d399' },
  { id: 'instrumental', name: 'Instrumental', color: '#facc15' },
  { id: 'solo', name: 'Solo', color: '#f87171' },
  { id: 'break', name: 'Break', color: '#2dd4bf' },
  { id: 'outro', name: 'Outro', color: '#60a5fa' },
  { id: 'part', name: 'Part', color: '#a1a1aa' },
] as const;

export const MIN_SECTION_SECONDS = 1;

export function sectionType(label: string): { id: string; name: string; color: string } {
  return SECTION_TYPES.find((type) => type.id === label) ?? SECTION_TYPES[SECTION_TYPES.length - 1];
}

/** "Verse 1", "Verse 2", "Bridge": numbered only when the song has more than one of them. */
export function sectionNames(sections: readonly SongSection[]): string[] {
  const seen = new Map<string, number>();
  return sections.map((section) => {
    const { name } = sectionType(section.label);
    if (sections.filter((other) => other.label === section.label).length === 1) return name;
    const number = (seen.get(section.label) ?? 0) + 1;
    seen.set(section.label, number);
    return `${name} ${number}`;
  });
}

/** Sets every section's end to the next one's start, and the last one's to the end of the song. */
function joined(sections: readonly SongSection[], duration: number): SongSection[] {
  return sections.map((section, index) => ({
    ...section,
    start: index === 0 ? 0 : section.start,
    end: sections[index + 1]?.start ?? duration,
  }));
}

const millis = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** Moves the boundary where section `index` starts; its neighbours keep at least a second. */
export function moveSectionStart(sections: readonly SongSection[], index: number, time: number, duration: number): SongSection[] {
  if (index <= 0 || index >= sections.length) return [...sections];
  const lowest = sections[index - 1].start + MIN_SECTION_SECONDS;
  const highest = sections[index].end - MIN_SECTION_SECONDS;
  if (highest < lowest) return [...sections];
  const start = millis(Math.min(highest, Math.max(lowest, time)));
  return joined(sections.map((section, i) => (i === index ? { ...section, start } : section)), duration);
}

/** True when a section can be cut at `time`, leaving at least a second on each side. */
export function canSplitAt(sections: readonly SongSection[], time: number): boolean {
  return sections.some((section) => time - section.start >= MIN_SECTION_SECONDS && section.end - time >= MIN_SECTION_SECONDS);
}

/** Cuts the section under `time` in two; both halves keep its type. */
export function splitSections(sections: readonly SongSection[], time: number, newId: string, duration: number): SongSection[] {
  if (!canSplitAt(sections, time)) return [...sections];
  const index = sectionIndexAt(sections, time);
  const second = { ...sections[index], id: newId, start: millis(time) };
  return joined([...sections.slice(0, index + 1), second, ...sections.slice(index + 1)], duration);
}

/** Removes a section; the one before it (or after, for the first) takes over its time. */
export function removeSection(sections: readonly SongSection[], id: string, duration: number): SongSection[] {
  if (sections.length <= 1) return [...sections];
  return joined(sections.filter((section) => section.id !== id), duration);
}

export function relabelSection(sections: readonly SongSection[], id: string, label: string): SongSection[] {
  return sections.map((section) => (section.id === id ? { ...section, label } : section));
}

/** The section playing at `time`; the last one at the very end of the song. */
export function sectionIndexAt(sections: readonly SongSection[], time: number): number {
  const index = sections.findIndex((section) => time >= section.start && time < section.end);
  return index === -1 && sections.length && time >= sections[sections.length - 1].end ? sections.length - 1 : index;
}

/** How long a section is in bars, rounded to a half bar; null without a tempo. */
export function barsIn(section: SongSection, bpm: number | null): number | null {
  if (!bpm) return null;
  return Math.round(((section.end - section.start) * bpm) / 60 / 4 * 2) / 2;
}

/** The closest of `points` (in order) to `time`, or null when there are none. */
export function nearest(points: readonly number[], time: number): number | null {
  if (points.length === 0) return null;
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle] < time) low = middle + 1;
    else high = middle;
  }
  return low > 0 && time - points[low - 1] <= points[low] - time ? points[low - 1] : points[low];
}

/** A boundary snaps to a bar within `barReach` seconds, else to a beat within half of that. */
export function snapToBeat(time: number, beats: readonly number[], downbeats: readonly number[], barReach: number): number {
  const bar = nearest(downbeats, time);
  if (bar !== null && Math.abs(bar - time) <= barReach) return bar;
  const beat = nearest(beats, time);
  return beat !== null && Math.abs(beat - time) <= barReach / 2 ? beat : time;
}

/** The next (`direction` 1) or previous (-1) of `points` from `time`; one second when there is none. */
export function stepPoint(points: readonly number[], time: number, direction: 1 | -1): number {
  const found = direction === 1
    ? points.find((point) => point > time + 0.01)
    : points.findLast((point) => point < time - 0.01);
  return found ?? time + direction;
}

/** The lyric line being sung at `time`, or -1. */
export function lineIndexAt(lines: readonly LyricLine[], time: number): number {
  return lines.findIndex((line) => line.start !== null && line.end !== null && time >= line.start && time < line.end);
}

const DEFAULT_LINE_SECONDS = 2;

/** Starts a line at `time`, keeping its length; the line then counts as timed. */
export function stampLine(lines: readonly LyricLine[], index: number, time: number, duration: number): LyricLine[] {
  return lines.map((line, i) => {
    if (i !== index) return line;
    const length = line.start !== null && line.end !== null && line.end > line.start ? line.end - line.start : DEFAULT_LINE_SECONDS;
    const start = millis(Math.min(time, duration));
    return { ...line, start, end: millis(Math.min(duration, start + length)), timed: true };
  });
}

/** "1:05.2": minutes, seconds and tenths. */
export function formatSongTime(seconds: number): string {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}
