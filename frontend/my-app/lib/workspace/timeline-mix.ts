/**
 * How loud and how visible each clip on the studio timeline is at a moment: its own volume
 * and opacity, its fades, its track's mute and solo, and music lowered under speech (dialogue,
 * narration or voiceover).
 */

import type { TimelineElement, TimelineState, TimelineTrack, TrackRole } from '../types/layers.types';

/** Music plays at this share of its volume while a dialogue or voiceover clip plays. */
export const DUCKED = 0.25;

const SPEECH: ReadonlySet<TrackRole> = new Set(['dialogue', 'narration', 'voiceover']);

export function isActiveAt(el: TimelineElement, time: number): boolean {
  return time >= el.startTime && time < el.startTime + el.duration;
}

/** 0 to 1: how far into its fade-in and fade-out the clip is at `time`; 1 with no fades. */
export function fadeAt(el: TimelineElement, time: number): number {
  const into = time - el.startTime;
  const left = el.startTime + el.duration - time;
  let level = 1;
  if (el.fadeIn > 0) level = Math.min(level, into / el.fadeIn);
  if (el.fadeOut > 0) level = Math.min(level, left / el.fadeOut);
  return Math.max(0, Math.min(1, level));
}

/** Whether the track can be heard: not muted, and soloed when any track is. */
export function isAudible(state: TimelineState, track: TimelineTrack): boolean {
  if (track.muted) return false;
  return !state.tracks.some((t) => t.solo) || track.solo;
}

/** Whether a dialogue, narration or voiceover clip can be heard at `time`. */
export function speechAt(state: TimelineState, time: number): boolean {
  return state.tracks.some(
    (track) => track.role && SPEECH.has(track.role) && isAudible(state, track) && track.elements.some((el) => isActiveAt(el, time) && el.volume > 0),
  );
}

export interface ClipMix {
  /** 0 to 1. */
  volume: number;
  /** 0 to 1. */
  opacity: number;
  /** Whether to draw it: picture tracks that are hidden (muted) are not. */
  visible: boolean;
}

/** The clip's volume, opacity and visibility at `time`. */
export function clipMix(state: TimelineState, track: TimelineTrack, el: TimelineElement, time: number, speech = speechAt(state, time)): ClipMix {
  const fade = fadeAt(el, time);
  const duck = track.role === 'music' && speech ? DUCKED : 1;
  const volume = isAudible(state, track) ? (el.volume / 100) * fade * duck : 0;
  return {
    volume: Math.max(0, Math.min(1, volume)),
    opacity: Math.max(0, Math.min(1, (el.opacity / 100) * fade)),
    visible: track.type === 'audio' || !track.muted,
  };
}

/** Stacking order for a picture track: tracks higher in the list draw on top. */
export function layerOf(state: TimelineState, trackIndex: number): number {
  return state.tracks.length - trackIndex;
}
