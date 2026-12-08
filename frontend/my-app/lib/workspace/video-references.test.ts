import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  type ReferenceItem,
  type ReferenceLimits,
  desiredLengths,
  referenceProblems,
  trimAction,
  referenceToken,
  tokensFor,
  urlsOf,
} from './video-references.ts';

const item = (id: string, kind: ReferenceItem['kind'], extra: Partial<ReferenceItem> = {}): ReferenceItem => ({
  id, kind, name: `${id}.file`, status: 'ready', url: `https://x/${id}`, ...extra,
});

const WAN: ReferenceLimits = {
  images: 10, videos: 5, audios: 5, tokenStyle: 'plain',
  videoClipSeconds: [1, 15], maxVideoSeconds: 15, maxAudioSeconds: 15, maxVideoPlusOutputSeconds: 30,
};

test('referenceToken follows each model family\'s style', () => {
  assert.equal(referenceToken('spaced', 'image', 0), '@Image 1');
  assert.equal(referenceToken('joined', 'video', 1), '@Video2');
  assert.equal(referenceToken('plain', 'audio', 2), 'Audio 3');
  assert.equal(referenceToken(null, 'audio', 0), null);
});

test('tokensFor numbers each kind on its own, in list order', () => {
  const tokens = tokensFor('spaced', [item('a', 'image'), item('b', 'video'), item('c', 'image')]);
  assert.deepEqual([...tokens.values()], ['@Image 1', '@Video 1', '@Image 2']);
});

test('no problems for references within the limits', () => {
  assert.deepEqual(referenceProblems(WAN, [item('a', 'video', { seconds: 10 }), item('b', 'image')], 5, 'Wan 3.0'), []);
});

test('a model without references refuses them', () => {
  assert.deepEqual(referenceProblems(undefined, [item('a', 'image')], 5, 'Kling 3.0 Pro'), [
    'Kling 3.0 Pro takes no reference images. Remove it or pick another model.',
  ]);
});

test('too many of one kind says how many to remove', () => {
  const limits: ReferenceLimits = { images: 10, videos: 5, audios: 3, tokenStyle: 'joined' };
  const audios = ['a', 'b', 'c', 'd'].map((id) => item(id, 'audio'));
  assert.deepEqual(referenceProblems(limits, audios, 5, 'Kling 4.0'), ['Kling 4.0 takes up to 3 reference audio clips. Remove 1.']);
});

test('clip length, total length and video-plus-output limits are checked', () => {
  const problems = referenceProblems(WAN, [item('a', 'video', { seconds: 16 }), item('b', 'audio', { seconds: 20 })], 20, 'Wan 3.0');
  assert.deepEqual(problems, [
    'a.file is 16s; Wan 3.0 takes video clips of 1–15s.',
    'Reference videos add up to 16s; Wan 3.0 takes up to 15s in all.',
    'Reference audio adds up to 20s; Wan 3.0 takes up to 15s in all.',
    'Reference videos (16s) plus the 20s clip come to 36s; Wan 3.0 allows up to 30s.',
  ]);
});

test('files whose length is unknown are not counted, and failed uploads are reported', () => {
  const problems = referenceProblems(WAN, [item('a', 'video', { seconds: null }), item('b', 'image', { status: 'failed', url: undefined })], 5, 'Wan 3.0');
  assert.deepEqual(problems, ['b.file did not upload. Remove it and try again.']);
});

test('the same file added twice gives one message, not two', () => {
  const limits: ReferenceLimits = { images: 10, videos: 5, audios: 3, tokenStyle: 'joined', audioClipSeconds: [5, 30] };
  const twice = [item('a', 'audio', { name: 'song.mp3', seconds: 93.9 }), item('b', 'audio', { name: 'song.mp3', seconds: 93.9 })];
  assert.deepEqual(referenceProblems(limits, twice, 5, 'Kling 4.0'), ['song.mp3 is 93.9s; Kling 4.0 takes audio clips of 5–30s.']);
});

const KLING: ReferenceLimits = { images: 10, videos: 5, audios: 3, tokenStyle: 'joined', audioClipSeconds: [5, 30] };
const SEEDANCE: ReferenceLimits = { images: 30, videos: 10, audios: 10, tokenStyle: 'spaced', maxVideoSeconds: 30, maxAudioSeconds: 30 };

test('desiredLengths cuts a clip to the longest the model takes', () => {
  const lengths = desiredLengths(KLING, [item('a', 'audio', { originalSeconds: 93.9 }), item('b', 'audio', { originalSeconds: 12 })], 5);
  assert.deepEqual([...lengths], [['a', 30], ['b', 12]]);
});

test('desiredLengths shares a total budget in proportion', () => {
  const lengths = desiredLengths(SEEDANCE, [item('a', 'audio', { originalSeconds: 40 }), item('b', 'audio', { originalSeconds: 20 })], 5);
  assert.deepEqual([...lengths], [['a', 20], ['b', 10]]);
});

test('desiredLengths leaves room for the output clip beside reference videos', () => {
  // Wan: each video 1–15s, 15s of video in all, and videos plus the clip at most 30s.
  const lengths = desiredLengths(WAN, [item('a', 'video', { originalSeconds: 40 })], 20);
  assert.deepEqual([...lengths], [['a', 10]]);
});

test('desiredLengths leaves out a clip trimming cannot fit', () => {
  // Kling audio must be 5–30s: a 3s clip is too short, and cutting cannot help.
  assert.deepEqual([...desiredLengths(KLING, [item('a', 'audio', { originalSeconds: 3 })], 5)], []);
});

test('trimAction asks before the first cut', () => {
  const long = item('a', 'audio', { originalSeconds: 93.9, seconds: 93.9 });
  assert.equal(trimAction(long, 30), 'ask');
  assert.equal(trimAction({ ...long, trimApproved: true }, 30), 'trim');
  assert.equal(trimAction({ ...long, keepOriginal: true }, 30), 'none');
});

test('trimAction cuts, restores or leaves a clip the user agreed to cut', () => {
  const long = item('a', 'audio', { originalSeconds: 93.9, seconds: 93.9, trimApproved: true });
  assert.equal(trimAction(long, 30), 'trim');
  assert.equal(trimAction({ ...long, seconds: 30, trimmedFrom: 12.4 }, 30), 'none');
  assert.equal(trimAction({ ...long, seconds: 30, trimmedFrom: 12.4 }, 20), 'trim');
  assert.equal(trimAction({ ...long, seconds: 30, trimmedFrom: 12.4 }, 100), 'restore');
  assert.equal(trimAction({ ...long, keepOriginal: true }, 30), 'none');
  assert.equal(trimAction(item('b', 'audio', { originalSeconds: 12, seconds: 12 }), 12), 'none');
});

test('urlsOf keeps uploaded files of one kind in order', () => {
  const items = [item('a', 'image'), item('b', 'video'), item('c', 'image', { status: 'uploading', url: undefined }), item('d', 'image')];
  assert.deepEqual(urlsOf(items, 'image'), ['https://x/a', 'https://x/d']);
});
