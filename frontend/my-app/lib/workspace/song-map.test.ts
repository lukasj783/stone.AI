import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  barsIn,
  canSplitAt,
  formatSongTime,
  lineIndexAt,
  moveSectionStart,
  nearest,
  relabelSection,
  removeSection,
  sectionIndexAt,
  sectionNames,
  snapToBeat,
  splitSections,
  stampLine,
  stepPoint,
  type LyricLine,
  type SongSection,
} from './song-map.ts';

const DURATION = 60;

function section(id: string, label: string, start: number, end: number): SongSection {
  return { id, label, start, end, energy: 0.5 };
}

const SONG = [section('a', 'intro', 0, 10), section('b', 'verse', 10, 30), section('c', 'chorus', 30, 45), section('d', 'verse', 45, 60)];
const times = (sections: SongSection[]) => sections.map(({ id, start, end }) => [id, start, end]);

test('sections are numbered only when there are several of a kind', () => {
  assert.deepEqual(sectionNames(SONG), ['Intro', 'Verse 1', 'Chorus', 'Verse 2']);
  assert.deepEqual(sectionNames([section('x', 'unheard of', 0, 60)]), ['Part']);
});

test('moving a boundary moves both neighbours and never squeezes one out', () => {
  assert.deepEqual(times(moveSectionStart(SONG, 2, 28, DURATION)), [['a', 0, 10], ['b', 10, 28], ['c', 28, 45], ['d', 45, 60]]);
  assert.equal(moveSectionStart(SONG, 2, 3, DURATION)[2].start, 11);
  assert.equal(moveSectionStart(SONG, 2, 99, DURATION)[2].start, 44);
  // The song always starts with its first section.
  assert.deepEqual(moveSectionStart(SONG, 0, 5, DURATION), SONG);
});

test('splitting cuts the section under the playhead', () => {
  const split = splitSections(SONG, 20, 'new', DURATION);
  assert.deepEqual(times(split).slice(1, 3), [['b', 10, 20], ['new', 20, 30]]);
  assert.equal(split[2].label, 'verse');
  assert.equal(canSplitAt(SONG, 10.5), false);
  assert.deepEqual(splitSections(SONG, 10.5, 'new', DURATION), SONG);
});

test('removing a section leaves no gap', () => {
  assert.deepEqual(times(removeSection(SONG, 'c', DURATION)), [['a', 0, 10], ['b', 10, 45], ['d', 45, 60]]);
  assert.deepEqual(times(removeSection(SONG, 'a', DURATION))[0], ['b', 0, 30]);
  assert.deepEqual(times(removeSection(SONG, 'd', DURATION)).at(-1), ['c', 30, 60]);
  assert.equal(removeSection([SONG[0]], 'a', DURATION).length, 1);
});

test('relabelling changes only that section', () => {
  assert.deepEqual(relabelSection(SONG, 'd', 'outro').map((s) => s.label), ['intro', 'verse', 'chorus', 'outro']);
});

test('the section at a time', () => {
  assert.equal(sectionIndexAt(SONG, 9.99), 0);
  assert.equal(sectionIndexAt(SONG, 10), 1);
  assert.equal(sectionIndexAt(SONG, 60), 3);
  assert.equal(sectionIndexAt([], 1), -1);
});

test('bars in a section', () => {
  assert.equal(barsIn(SONG[1], 120), 10);
  assert.equal(barsIn(section('x', 'verse', 0, 3), 120), 1.5);
  assert.equal(barsIn(SONG[1], null), null);
});

test('boundaries snap to bars first, then beats', () => {
  const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];
  const bars = [0, 2, 4];
  assert.equal(nearest(bars, 2.9), 2);
  assert.equal(nearest(bars, 3.1), 4);
  assert.equal(nearest(bars, 99), 4);
  assert.equal(nearest([], 1), null);
  assert.equal(snapToBeat(1.7, beats, bars, 0.4), 2);
  assert.equal(snapToBeat(1.45, beats, bars, 0.4), 1.5);
  assert.equal(snapToBeat(1.25, beats, bars, 0.4), 1.25);
  assert.equal(snapToBeat(1.7, [], [], 0.4), 1.7);
});

test('stepping a boundary goes to the next or previous beat', () => {
  assert.equal(stepPoint([0, 2, 4], 2, 1), 4);
  assert.equal(stepPoint([0, 2, 4], 2, -1), 0);
  assert.equal(stepPoint([0, 2, 4], 4, 1), 5);
});

test('lyric lines: the one playing, and setting a line to the playhead', () => {
  const lines: LyricLine[] = [
    { text: 'Nakupenda', section: null, start: 10, end: 13, timed: true },
    { text: 'Milele', section: null, start: null, end: null, timed: false },
  ];
  assert.equal(lineIndexAt(lines, 12), 0);
  assert.equal(lineIndexAt(lines, 13), -1);
  const [moved] = stampLine(lines, 0, 20, DURATION);
  assert.deepEqual([moved.start, moved.end, moved.timed], [20, 23, true]);
  const stamped = stampLine(lines, 1, 59, DURATION)[1];
  assert.deepEqual([stamped.start, stamped.end, stamped.timed], [59, 60, true]);
});

test('song times', () => {
  assert.equal(formatSongTime(0), '0:00.0');
  assert.equal(formatSongTime(65.24), '1:05.2');
  assert.equal(formatSongTime(59.97), '1:00.0');
  assert.equal(formatSongTime(600), '10:00.0');
});
