import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_TOOLS } from './image-tools.ts';
import { IMAGE_PANEL_LOADERS } from './image-panels.ts';
import { resolveTool, toolHref } from './resolve-tool.ts';

test('menu order matches the current Image menu', () => {
  assert.deepEqual(IMAGE_TOOLS.map((t) => t.label), [
    'Image Home', 'Create Image', 'Edit Image', 'Chat to Edit', 'Face Swap',
    'Character', 'Multiple Angle', 'Image Upscale', 'Train a Model',
  ]);
  assert.deepEqual(IMAGE_TOOLS.map((t) => t.slug), [
    '', 'create', 'edit', 'chat', 'face-swap', 'character', 'multiple-angle', 'upscale', 'train',
  ]);
});

test('known slugs resolve', () => {
  assert.equal(resolveTool(IMAGE_TOOLS, undefined)?.slug, '');
  assert.equal(resolveTool(IMAGE_TOOLS, [])?.slug, '');
  assert.equal(resolveTool(IMAGE_TOOLS, ['face-swap'])?.slug, 'face-swap');
  assert.equal(resolveTool(IMAGE_TOOLS, ['upscale'])?.slug, 'upscale');
  assert.equal(resolveTool(IMAGE_TOOLS, ['create'])?.slug, 'create');
  assert.equal(resolveTool(IMAGE_TOOLS, ['multiple-angle'])?.slug, 'multiple-angle');
});

test('unknown slug, extra segment and tools without a panel resolve to null', () => {
  assert.equal(resolveTool(IMAGE_TOOLS, ['nope']), null);
  assert.equal(resolveTool(IMAGE_TOOLS, ['face-swap', 'extra']), null);
  assert.equal(resolveTool(IMAGE_TOOLS, ['chat']), null); // not moved yet
});

test('toolHref', () => {
  assert.equal(toolHref('/image', ''), '/image');
  assert.equal(toolHref('/image', 'face-swap'), '/image/face-swap');
});

test('every entry with hasPanel has a loader, and no loader lacks an entry', () => {
  const withPanel = IMAGE_TOOLS.filter((t) => t.hasPanel).map((t) => t.slug).sort();
  assert.deepEqual(Object.keys(IMAGE_PANEL_LOADERS).sort(), withPanel);
});
