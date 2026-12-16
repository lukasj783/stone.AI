import { test } from 'node:test';
import assert from 'node:assert/strict';

import { INITIAL_TIMELINE_STATE, type TimelineState } from '../types/layers.types.ts';
import { type ShotClip, mergeShotClips, sceneOf } from './timeline-shots.ts';
import { applyFormat } from './timeline-formats.ts';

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

test('shots go on the main track, not the B-roll above it, and each scene gets a marker', () => {
  const film = applyFormat(INITIAL_TIMELINE_STATE, 'feature-film');
  const shots: ShotClip[] = [
    { ...clip('a', 0, 4), label: 'Scene 1 · Shot 1' },
    { ...clip('b', 4, 3), label: 'Scene 1 · Shot 2' },
    { ...clip('c', 7, 5), label: 'Scene 2 · Shot 1' },
  ];
  const { state } = mergeShotClips(film, shots);
  assert.equal(state.tracks.find((t) => t.label === 'Main')?.elements.length, 3);
  assert.equal(state.tracks.find((t) => t.label === 'B-roll')?.elements.length, 0);
  assert.deepEqual(state.markers?.map((m) => [m.label, m.time, m.kind]), [['Scene 1', 0, 'scene'], ['Scene 2', 7, 'scene']]);

  // Shots added later do not mark a scene twice.
  const more = mergeShotClips(state, [{ ...clip('d', 12, 2), label: 'Scene 2 · Shot 2' }]).state;
  assert.equal(more.markers?.length, 2);
});

test('the scene is read from the shot label', () => {
  assert.equal(sceneOf('Scene 12 · Shot 3'), 12);
  assert.equal(sceneOf('Shot 3'), null);
});

test('shots cut to a song go to their own time, trimmed, unless something is there', () => {
  const inSong = (id: string, start: number, duration: number): ShotClip => ({ ...clip(id, start, duration), in_song: true, source_duration: 4 });
  const first = mergeShotClips(INITIAL_TIMELINE_STATE, [inSong('b', 12, 2)]).state;
  // The shot before it, made later, still lands in front of it.
  const { state } = mergeShotClips(first, [clip('x', 0, 5), inSong('a', 10, 2), inSong('c', 13, 2)]);
  assert.deepEqual(videoElements(state).map((el) => [el.assetName, el.startTime, el.duration, el.sourceDuration]), [
    ['Shot b', 12, 2, 4],
    ['Shot x', 14, 5, 5],
    ['Shot a', 10, 2, 4],
    ['Shot c', 19, 2, 4],
  ]);
});
