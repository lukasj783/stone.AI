import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bestWindowStart } from './smart-trim.ts';

const FRAME = 0.05;

/** `seconds` of loudness `level`, one value per frame. */
const span = (seconds: number, level: number) => Array.from({ length: Math.round(seconds / FRAME) }, () => level);

test('a file shorter than the cut starts at the beginning', () => {
  assert.equal(bestWindowStart(span(4, 0.5), FRAME, 5), 0);
});

test('silence starts at the beginning', () => {
  assert.equal(bestWindowStart(span(60, 0), FRAME, 10), 0);
});

test('the loudest stretch is kept, skipping a quiet intro', () => {
  // 20s of near-silence, 10s of speech, 30s of quiet music.
  const energy = [...span(20, 0.001), ...span(10, 0.4), ...span(30, 0.05)];
  const start = bestWindowStart(energy, FRAME, 10);
  assert.ok(start >= 19.5 && start <= 20.5, `expected a start near 20s, got ${start}`);
});

test('a short loud stretch sits in the middle of a longer cut', () => {
  // Loud from 32s to 45s in a 60s file; every 30s cut starting from 15s to 30s (the latest
  // that still fits) holds all of it, so the middle one, about 22.5s, is taken.
  const energy = [...span(32, 0.001), ...span(13, 0.4), ...span(15, 0.001)];
  const start = bestWindowStart(energy, FRAME, 30);
  assert.ok(start >= 22 && start <= 23, `expected a start near 22.5s, got ${start}`);
});

test('background hiss does not pull the cut off centre', () => {
  // As above, with faint noise that makes no two windows score exactly the same.
  let seed = 7;
  const noise = () => { seed = (seed * 16807) % 2147483647; return 0.0005 + (seed / 2147483647) * 0.001; };
  const energy = [...span(32, 0).map(noise), ...span(13, 0.4), ...span(15, 0).map(noise)];
  const start = bestWindowStart(energy, FRAME, 30);
  assert.ok(start >= 21.5 && start <= 23.5, `expected a start near 22.5s, got ${start}`);
});

test('the start moves onto a nearby pause', () => {
  // Loud throughout, loudest from 30s to 50.35s, with a short pause at 30.3s: the loudest
  // 20s starts at 30.35s, and the pause is within reach of it.
  const energy = [...span(30, 0.2), ...span(0.3, 0.3), ...span(0.05, 0.01), ...span(20, 0.3), ...span(10, 0.2)];
  const start = bestWindowStart(energy, FRAME, 20);
  assert.equal(start, 30.3);
});
