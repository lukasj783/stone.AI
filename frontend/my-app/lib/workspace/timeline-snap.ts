/**
 * The studio timeline's grid and snapping. In beats mode the ruler counts bars and clips snap
 * to beats; in timecode mode the ruler shows HH:MM:SS:FF and clips snap to frames. Either way
 * clips snap to the start, the playhead, other clips' edges, markers and the runtime limit.
 */

import type { TimelineGridMode, TimelineState } from '../types/layers.types';

/** How close, in screen pixels, a clip edge must come to a point to snap to it. */
export const SNAP_PIXELS = 8;

/** Lowest and highest tempo the beat grid takes. */
export const MIN_BPM = 20;
export const MAX_BPM = 300;

export const FRAME_RATES = [24, 25, 30, 60] as const;
export const DEFAULT_FPS = 30;

/** A tempo the grid can use, or null. */
export function validBpm(bpm: number | null | undefined): number | null {
  return typeof bpm === 'number' && Number.isFinite(bpm) && bpm >= MIN_BPM && bpm <= MAX_BPM ? bpm : null;
}

export function gridModeOf(state: Pick<TimelineState, 'gridMode'>): TimelineGridMode {
  return state.gridMode ?? 'timecode';
}

export function fpsOf(state: Pick<TimelineState, 'fps'>): number {
  return state.fps && state.fps > 0 ? state.fps : DEFAULT_FPS;
}

/** The times of the beats from `offset` up to `until`, in seconds. */
export function beatTimes(bpm: number, offset: number, until: number): number[] {
  const beat = 60 / bpm;
  const times: number[] = [];
  for (let t = Math.max(0, offset % beat); t <= until + 1e-9; t += beat) times.push(t);
  return times;
}

/** "00:01:05:12": hours, minutes, seconds and frames at `fps`. */
export function formatTimecode(seconds: number, fps: number): string {
  const totalFrames = Math.round(Math.max(0, seconds) * fps);
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(totalSeconds % 60)}:${pad(frames)}`;
}

const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

/** Seconds between ruler labels, so that they are at least `minPixels` apart. */
export function rulerStep(zoomLevel: number, minPixels: number): number {
  return RULER_STEPS.find((step) => step * zoomLevel >= minPixels) ?? RULER_STEPS[RULER_STEPS.length - 1];
}

/** Every point a clip can snap to, apart from the edges of the clips in `exclude`. */
export function snapPoints(state: TimelineState, exclude: string | readonly string[] | null = null): number[] {
  const skip = new Set(exclude === null ? [] : typeof exclude === 'string' ? [exclude] : exclude);
  const points = [0, state.currentTime];
  for (const track of state.tracks) {
    for (const el of track.elements) {
      if (skip.has(el.id)) continue;
      points.push(el.startTime, el.startTime + el.duration);
    }
  }
  for (const marker of state.markers ?? []) points.push(marker.time);
  if (state.runtimeLimit) points.push(state.runtimeLimit);
  const bpm = validBpm(state.bpm);
  if (gridModeOf(state) === 'beats' && bpm) points.push(...beatTimes(bpm, state.beatOffset ?? 0, state.totalDuration));
  return points;
}

/** The nearest point within `threshold` seconds of `time`, or `time` itself. */
export function snapTime(time: number, points: readonly number[], threshold: number): number {
  let best = time;
  let bestDistance = threshold;
  for (const point of points) {
    const distance = Math.abs(point - time);
    if (distance <= bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

/** `time` on the nearest frame. */
export function toFrame(time: number, fps: number): number {
  return Math.round(time * fps) / fps;
}

/**
 * A time snapped for the grid: to the nearest point within `threshold`, else, in timecode mode,
 * to the nearest frame.
 */
export function snapToGrid(state: TimelineState, time: number, points: readonly number[], threshold: number): number {
  const snapped = snapTime(time, points, threshold);
  if (snapped !== time) return snapped;
  return gridModeOf(state) === 'timecode' ? toFrame(time, fpsOf(state)) : time;
}

/**
 * Where a clip of `duration` starting near `start` should start: its start or its end snapped
 * to the nearest point within `threshold` seconds, whichever is closer.
 */
export function snapClipStart(start: number, duration: number, points: readonly number[], threshold: number): number {
  const byStart = snapTime(start, points, threshold);
  const byEnd = snapTime(start + duration, points, threshold) - duration;
  const startMoved = Math.abs(byStart - start);
  const endMoved = Math.abs(byEnd - start);
  if (byStart === start && byEnd === start) return Math.max(0, start);
  if (byStart === start) return Math.max(0, byEnd);
  if (byEnd === start) return Math.max(0, byStart);
  return Math.max(0, startMoved <= endMoved ? byStart : byEnd);
}

/** A clip's start snapped for the grid: by its edges to a point, else in timecode mode to a frame. */
export function snapClipToGrid(state: TimelineState, start: number, duration: number, points: readonly number[], threshold: number): number {
  const snapped = snapClipStart(start, duration, points, threshold);
  if (snapped !== Math.max(0, start)) return snapped;
  return gridModeOf(state) === 'timecode' ? Math.max(0, toFrame(start, fpsOf(state))) : snapped;
}
