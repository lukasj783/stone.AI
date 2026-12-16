/**
 * Moving the studio timeline's playhead while it plays.
 */

import type { TimelineState } from '../types/layers.types';
import { contentEnd } from './timeline-edit.ts'; // extension so `node --test` can load it

export { contentEnd };

/**
 * The state `elapsed` seconds of playing later. The playhead wraps from the end of the loop to
 * its start when a loop is set, and otherwise stops, and playing stops, at the end of the last
 * clip. Unchanged when not playing.
 */
export function advancePlayhead(state: TimelineState, elapsed: number): TimelineState {
  if (!state.isPlaying || !(elapsed > 0)) return state;
  const next = state.currentTime + elapsed;

  const { loopStart, loopEnd } = state;
  if (loopEnd !== null && loopEnd > (loopStart ?? 0) && state.currentTime < loopEnd) {
    return { ...state, currentTime: next >= loopEnd ? loopStart ?? 0 : next };
  }

  const end = contentEnd(state.tracks);
  if (next >= end) return { ...state, currentTime: end, isPlaying: false };
  return { ...state, currentTime: next };
}

/**
 * The state after pressing Play or Pause. Play starts again from the beginning when the
 * playhead is at or past the end of the last clip, and does nothing on an empty timeline.
 */
export function togglePlayback(state: TimelineState): TimelineState {
  if (state.isPlaying) return { ...state, isPlaying: false };
  const end = contentEnd(state.tracks);
  if (end <= 0) return state;
  const atEnd = state.currentTime >= end - 0.01;
  return { ...state, isPlaying: true, currentTime: atEnd ? 0 : state.currentTime };
}
