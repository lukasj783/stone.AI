import test from 'node:test';
import assert from 'node:assert/strict';
import { clipFacts, clipFromHistoryRow, clipMaker, makerName, timeAgo, type ClipInfo } from './video-clips.ts';

const base: ClipInfo = { id: '1', url: 'https://x/v.mp4', model: 'alibaba/happywan/text-to-video', modelName: 'HappyWan', prompt: 'a cat' };

test('clipFacts lists what is known, in order, and skips what is not', () => {
  assert.deepEqual(
    clipFacts({ ...base, mode: 'Lip Sync', duration: 5, resolution: '4k', aspectRatio: '16:9', audio: true, references: 3 }),
    ['Lip Sync', '5s', '4K', '16:9', 'Audio', '3 references'],
  );
  assert.deepEqual(clipFacts({ ...base, audio: false, references: 1 }), ['No audio', '1 reference']);
  assert.deepEqual(clipFacts({ ...base, audio: null, references: 0 }), []);
});

test('timeAgo reads like a person would say it', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  assert.equal(timeAgo('2026-12-13T11:59:40Z', now), 'just now');
  assert.equal(timeAgo('2026-12-13T11:58:00Z', now), '2 min ago');
  assert.equal(timeAgo('2026-12-13T09:00:00Z', now), '3 h ago');
  assert.equal(timeAgo('2026-12-11T12:00:00Z', now), '2 days ago');
  assert.equal(timeAgo('2026-11-01T12:00:00Z', now), 'Nov 1');
  assert.equal(timeAgo(null, now), null);
  assert.equal(timeAgo('not a date', now), null);
});

test('makerName names the company from the model id', () => {
  assert.equal(makerName('sand-ai/magi-2/text-to-video'), 'Sand AI');
  assert.equal(makerName('kwaivgi/kling-v4.0/image-to-video'), 'Kuaishou');
  assert.equal(makerName('someone/else'), undefined);
});

test('clipFromHistoryRow keeps a saved generation, dropping an aspect ratio the model did not use', () => {
  const row = {
    id: 7, generation_type: 'image-to-video', model: 'alibaba/wan-3.0/image-to-video', prompt: 'waves',
    result_video_url: 'https://x/7.mp4', created_at: '2026-12-13T10:00:00Z', aspect_ratio: '16:9', duration: 8, resolution: '720p',
  };
  const followsImage = clipFromHistoryRow(row, () => ({ name: 'Wan 3.0', aspectFollowsInput: true }));
  assert.deepEqual(followsImage, {
    id: '7', url: 'https://x/7.mp4', model: 'alibaba/wan-3.0/image-to-video', modelName: 'Wan 3.0', prompt: 'waves',
    duration: 8, resolution: '720p', aspectRatio: null, createdAt: '2026-12-13T10:00:00Z',
  });
  assert.equal(clipFromHistoryRow(row, () => ({ name: 'Wan 3.0' }))?.aspectRatio, '16:9');
  // An unknown model keeps its id as its name; a row without a video is skipped.
  assert.equal(clipFromHistoryRow(row, () => undefined)?.modelName, 'alibaba/wan-3.0/image-to-video');
  assert.equal(clipFromHistoryRow({ ...row, result_video_url: null }, () => undefined), null);
});

test('image results list their pixel size, and a named maker wins over the model id', () => {
  assert.deepEqual(clipFacts({ ...base, kind: 'image', resolution: '2K', dimensions: '1024 × 768', aspectRatio: '4:3' }), ['2K', '1024 × 768', '4:3']);
  assert.equal(clipMaker({ model: 'nanobanana', maker: 'Google' }), 'Google');
  assert.equal(clipMaker({ model: 'bytedance/seedream-v4.5' }), 'ByteDance');
  assert.equal(clipMaker({ model: 'nanobanana' }), undefined);
});
