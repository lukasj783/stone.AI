import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjacentMarker, clipsInWindow, fitZoom, MAX_ZOOM, MIN_ZOOM, showsDetail, visibleWindow } from './timeline-view.ts';
import { applyFormat, formatForVideoType, FORMAT_PRESETS } from './timeline-formats.ts';
import { INITIAL_TIMELINE_STATE, type TimelineMarker } from '../types/layers.types.ts';

test('the window is what the scroll shows, with a margin each side', () => {
  assert.deepEqual(visibleWindow(1000, 800, 10, 100), { start: 90, end: 190 });
  assert.equal(visibleWindow(0, 800, 10, 100).start, 0);
});

test('only clips that overlap the window are drawn', () => {
  const clips = [
    { id: 'before', startTime: 0, duration: 5 },
    { id: 'edge', startTime: 8, duration: 5 },
    { id: 'inside', startTime: 20, duration: 5 },
    { id: 'after', startTime: 500, duration: 5 },
  ];
  assert.deepEqual(clipsInWindow(clips, { start: 10, end: 100 }).map((c) => c.id), ['edge', 'inside']);
});

test('a thousand shots of a two-hour film draw only the few in view', () => {
  const shots = Array.from({ length: 1000 }, (_, i) => ({ startTime: i * 7.2, duration: 7.2 }));
  // Zoomed to 10 px/s on a 1200 px view, scrolled an hour in.
  const drawn = clipsInWindow(shots, visibleWindow(36000, 1200, 10));
  assert.ok(drawn.length < 40, `${drawn.length} drawn`);
});

test('narrow clips are drawn plainly', () => {
  assert.equal(showsDetail(20), false);
  assert.equal(showsDetail(120), true);
});

test('zoom to fit fills the width, within the limits', () => {
  assert.equal(fitZoom(100, 1000), 10);
  assert.equal(fitZoom(7200, 1200), 0.166);
  assert.equal(fitZoom(0.001, 1000), MAX_ZOOM);
  assert.equal(fitZoom(1e9, 10), MIN_ZOOM);
});

test('next and previous marker move on from the one stood on', () => {
  const markers = [5, 20, 40].map((time, i) => ({ id: `${i}`, time, label: `${i}`, kind: 'scene' }) as TimelineMarker);
  assert.equal(adjacentMarker(markers, 5, 1), 20);
  assert.equal(adjacentMarker(markers, 20, -1), 5);
  assert.equal(adjacentMarker(markers, 40, 1), null);
});

test('every Studio video type has a preset', () => {
  const studioTypes = ['feature_film', 'short_film', 'music_video', 'documentary', 'advertisement', 'explainer', 'educational'];
  assert.deepEqual(studioTypes.map(formatForVideoType), FORMAT_PRESETS.map((p) => p.id).sort((a, b) =>
    studioTypes.map(formatForVideoType).indexOf(a) - studioTypes.map(formatForVideoType).indexOf(b)));
  assert.equal(formatForVideoType('unknown'), undefined);
});

test('a documentary lowers its music under narration; a lesson is in chapters at 30 fps', () => {
  const doc = applyFormat(INITIAL_TIMELINE_STATE, 'documentary');
  assert.deepEqual(doc.tracks.map((t) => t.role), ['captions', 'overlay', 'broll', 'main', 'dialogue', 'narration', 'music']);
  assert.equal(doc.fps, 25);
  const lesson = applyFormat(INITIAL_TIMELINE_STATE, 'educational');
  assert.deepEqual([lesson.fps, lesson.ripple, FORMAT_PRESETS.find((p) => p.id === 'educational')?.markerKind], [30, true, 'chapter']);
});
