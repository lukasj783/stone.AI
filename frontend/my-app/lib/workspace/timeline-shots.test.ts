import { test } from 'node:test';
import assert from 'node:assert/strict';

import { INITIAL_TIMELINE_STATE, type TimelineState } from '../types/layers.types.ts';
import { type ShotClip, mergeShotClips } from './timeline-shots.ts';

const clip = (id: string, start: number, duration: number): ShotClip => ({
  timeline_item_id: id, shot_id: `shot-${id}`, asset_id: `asset-${id}`, url: `https://x/${id}.mp4`,
  start_time: start, duration, label: `Shot ${id}`,
});

const videoElements = (state: TimelineState) => state.tracks.find((track) => track.type === 'video')!.elements;

test('new shot clips go onto the video track, one after another', () => {
  const { state, added } = mergeShotClips(INITIAL_TIMELINE_STATE, [clip('a', 0, 5), clip('b', 5, 4)]);
  assert.equal(added, 2);
  assert.deepEqual(videoElements(state).map((el) => [el.assetName, el.startTime, el.duration, el.assetUrl]), [
    ['Shot a', 0, 5, 'https://x/a.mp4'],
    ['Shot b', 5, 4, 'https://x/b.mp4'],
  ]);
  assert.deepEqual(state.importedTimelineItemIds, ['a', 'b']);
});

test('clips go after what the editor already has on the video track', () => {
  const first = mergeShotClips(INITIAL_TIMELINE_STATE, [clip('a', 0, 5)]).state;
  const { state } = mergeShotClips(first, [clip('a', 0, 5), clip('b', 5, 4)]);
  assert.deepEqual(videoElements(state).map((el) => [el.assetName, el.startTime]), [['Shot a', 0], ['Shot b', 5]]);
});

test('a clip taken in before is not added again, even after it was deleted', () => {
  const first = mergeShotClips(INITIAL_TIMELINE_STATE, [clip('a', 0, 5)]).state;
  const deleted: TimelineState = { ...first, tracks: first.tracks.map((track) => ({ ...track, elements: [] })) };
  const { state, added } = mergeShotClips(deleted, [clip('a', 0, 5)]);
  assert.equal(added, 0);
  assert.equal(state, deleted);
});

test('the timeline grows to fit long clips', () => {
  const { state } = mergeShotClips(INITIAL_TIMELINE_STATE, [clip('a', 0, 75)]);
  assert.equal(state.totalDuration, 90);
});
