import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advancePlayhead, contentEnd, togglePlayback } from './timeline-playback.ts';
import { DEFAULT_TIMELINE_ELEMENT, INITIAL_TIMELINE_STATE, type TimelineState } from '../types/layers.types.ts';

function withClips(clips: { start: number; duration: number }[], overrides: Partial<TimelineState> = {}): TimelineState {
  const [video, ...rest] = INITIAL_TIMELINE_STATE.tracks;
  const elements = clips.map((clip, index) => ({
    ...DEFAULT_TIMELINE_ELEMENT,
    id: `clip-${index}`,
    assetId: `asset-${index}`,
    assetUrl: `https://example.test/${index}.mp4`,
    assetName: `Clip ${index}`,
    assetType: 'video' as const,
    startTime: clip.start,
    duration: clip.duration,
  }));
  return { ...INITIAL_TIMELINE_STATE, tracks: [{ ...video, elements }, ...rest], ...overrides };
}

test('content ends where the last clip on any track ends', () => {
  assert.equal(contentEnd(withClips([{ start: 0, duration: 5 }, { start: 5, duration: 3 }]).tracks), 8);
  assert.equal(contentEnd(INITIAL_TIMELINE_STATE.tracks), 0);
});

test('playing moves the playhead on by the time that passed', () => {
  const state = withClips([{ start: 0, duration: 10 }], { isPlaying: true, currentTime: 2 });
  assert.equal(advancePlayhead(state, 0.5).currentTime, 2.5);
});

test('the playhead stops, and playing stops, at the end of the last clip', () => {
  const state = withClips([{ start: 0, duration: 4 }], { isPlaying: true, currentTime: 3.9 });
  const next = advancePlayhead(state, 0.5);
  assert.equal(next.currentTime, 4);
  assert.equal(next.isPlaying, false);
});

test('a paused timeline does not move', () => {
  const state = withClips([{ start: 0, duration: 4 }], { isPlaying: false, currentTime: 1 });
  assert.equal(advancePlayhead(state, 1), state);
});

test('a loop wraps back to its start', () => {
  const state = withClips([{ start: 0, duration: 20 }], { isPlaying: true, currentTime: 5.9, loopStart: 2, loopEnd: 6 });
  assert.equal(advancePlayhead(state, 0.2).currentTime, 2);
});

test('play restarts from the beginning at the end, and does nothing when empty', () => {
  const ended = withClips([{ start: 0, duration: 4 }], { currentTime: 4 });
  assert.deepEqual([togglePlayback(ended).isPlaying, togglePlayback(ended).currentTime], [true, 0]);

  const midway = withClips([{ start: 0, duration: 4 }], { currentTime: 1.5 });
  assert.equal(togglePlayback(midway).currentTime, 1.5);

  assert.equal(togglePlayback(INITIAL_TIMELINE_STATE).isPlaying, false);
});
