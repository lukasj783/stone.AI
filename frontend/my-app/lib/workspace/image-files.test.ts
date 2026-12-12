import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aspectRatioValue, downloadFileName } from './image-files.ts';

const date = new Date(2026, 11, 12, 14, 30); // 12 Dec 2026, 14:30 local time

test('downloadFileName names the tool, model, time and position', () => {
  assert.equal(
    downloadFileName({ tool: 'create', model: 'Nano Banana 2', url: 'https://x.supabase.co/storage/v1/a/b.png', index: 0, date }),
    'create-nano-banana-2-20261212-1430-1.png',
  );
});

test('downloadFileName keeps the extension of the address, ignoring its query', () => {
  assert.equal(downloadFileName({ tool: 'chat', model: 'GPT Image 2.6 Flare Edit', url: 'https://cdn.example/out.webp?token=1', index: 2, date }),
    'chat-gpt-image-2-6-flare-edit-20261212-1430-3.webp');
  assert.equal(downloadFileName({ tool: 'chat', model: 'X', url: 'https://cdn.example/out.JPEG', index: 0, date }),
    'chat-x-20261212-1430-1.jpg');
});

test('downloadFileName reads the type of a data address and falls back to png', () => {
  assert.equal(downloadFileName({ tool: 'face-swap', url: 'data:image/jpeg;base64,AAAA', index: 0, date }), 'face-swap-20261212-1430-1.jpg');
  assert.equal(downloadFileName({ tool: 'upscale', url: 'https://cdn.example/result', index: 0, date }), 'upscale-20261212-1430-1.png');
});

test('aspectRatioValue reads "w:h" on its own or inside a preset label', () => {
  assert.equal(aspectRatioValue('16:9'), 16 / 9);
  assert.equal(aspectRatioValue('Classic (4:3)'), 4 / 3);
  assert.equal(aspectRatioValue('Cinematic (2.39:1)'), 2.39);
});

test('aspectRatioValue falls back to square for anything it cannot read', () => {
  assert.equal(aspectRatioValue(undefined), 1);
  assert.equal(aspectRatioValue('wide'), 1);
  assert.equal(aspectRatioValue('0:9'), 1);
});
