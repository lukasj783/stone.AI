import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  canJoinNext, canMoveShotStart, joinNext, moveShotStart, renamedInShots, shotIndexAt, shotsBySection, splitPoint, splitShot, sungIn,
  type PlannedShot,
} from './shot-plan.ts';

const shot = (id: string, start: number, end: number): PlannedShot => ({
  id, start, end, type: 'story', description: `Shot ${id}`, shot_size: 'wide shot', camera_angle: 'eye level', camera_motion: 'static',
  characters: ['Asha'], place: 'Beach', objects: [],
});

const shots = [shot('a', 0, 4), shot('b', 4, 8), shot('c', 8, 20)];
const times = (list: PlannedShot[]) => list.map(({ id, start, end }) => [id, start, end]);

test('moving a cut changes both shots around it, and stops at the shortest and longest clip', () => {
  assert.deepEqual(times(moveShotStart(shots, 1, 3, 20)), [['a', 0, 3], ['b', 3, 8], ['c', 8, 20]]);
  assert.equal(canMoveShotStart(shots, 1, 0.2), false);
  assert.equal(canMoveShotStart(shots, 2, 4.5), false); // c would run for 15.5 s
  assert.equal(canMoveShotStart(shots, 2, 5), true);
  assert.equal(canMoveShotStart(shots, 0, 1), false); // the song's first shot starts with it
});

test('a shot is split on the beat nearest the playhead, or else its middle', () => {
  const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5];
  assert.equal(splitPoint(shots[0], 1.2, beats), 1);
  assert.equal(splitPoint(shots[0], 12, beats), 2);
  assert.equal(splitPoint(shots[0], 12, []), 2);
  assert.equal(splitPoint(shot('x', 0, 0.8), 0.4, beats), null);

  const split = splitShot(shots, 0, 1, 'new', 20);
  assert.deepEqual(times(split).slice(0, 2), [['a', 0, 1], ['new', 1, 4]]);
  assert.equal(split[1].description, 'Shot a');
});

test('joining removes the next shot, unless the result is too long for one clip', () => {
  assert.deepEqual(times(joinNext(shots, 0, 20)), [['a', 0, 8], ['c', 8, 20]]);
  assert.equal(canJoinNext(shots, 1), false); // 16 s
  assert.equal(canJoinNext(shots, 2), false); // nothing after it
});

test('shots belong to the section they start in, also when their times are a hair early', () => {
  const sections = [
    { id: 'v', label: 'verse', start: 0, end: 8.0004, energy: 0 },
    { id: 'c', label: 'chorus', start: 8.0004, end: 20, energy: 1 },
  ];
  assert.deepEqual(shotsBySection(shots, sections).map((group) => [group.section, group.first, group.shots.length]), [[0, 0, 2], [1, 2, 1]]);
  assert.equal(shotIndexAt(shots, 4), 1);
  assert.equal(shotIndexAt(shots, 20), 2);
});

test('a line is heard in every shot it reaches into, but not where it only touches', () => {
  const line = (text: string, start: number | null, end: number | null) => ({ text, section: null, start, end, timed: true });
  const lines = [line('over the cut', 3, 5), line('touches', 7.9, 10), line('no time', null, null)];
  assert.deepEqual(shots.map((item) => sungIn(item, lines)), [['over the cut'], ['over the cut'], ['touches']]);
});

test('renaming follows into the shots', () => {
  assert.deepEqual(renamedInShots(shots, 'characters', 'Asha', 'Zuri')[0].characters, ['Zuri']);
  assert.equal(renamedInShots(shots, 'places', 'Beach', 'Pier')[2].place, 'Pier');
  assert.equal(renamedInShots(shots, 'objects', 'Guitar', 'Drum')[0], shots[0]);
});
