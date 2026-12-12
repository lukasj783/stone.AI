import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_BASE, IMAGE_TOOLS } from './image-tools.ts';
import { IMAGE_PANEL_LOADERS } from './image-panels.ts';
import { fullLayoutHrefs, resolveTool, toolHref } from './resolve-tool.ts';

test('menu order matches the current Image menu', () => {
  assert.deepEqual(IMAGE_TOOLS.map((t) => t.label), [
    'Image Home', 'Create Image', 'Edit Image', 'Chat to Edit', 'Face Swap',
    'Character', 'Multiple Angle', 'Image Upscale', 'Train a Model',
  ]);
  assert.deepEqual(IMAGE_TOOLS.map((t) => t.slug), [
    '', 'create', 'edit', 'chat', 'face-swap', 'character', 'multiple-angle', 'upscale', 'train',
  ]);
});

test('every Image tool is served by the workspace route', () => {
  assert.equal(resolveTool(IMAGE_TOOLS, undefined)?.slug, '');
  assert.equal(resolveTool(IMAGE_TOOLS, [])?.slug, '');
  for (const { slug } of IMAGE_TOOLS.filter((t) => t.slug)) {
    assert.equal(resolveTool(IMAGE_TOOLS, [slug])?.slug, slug);
  }
});

test('unknown slug and extra segment resolve to null', () => {
  assert.equal(resolveTool(IMAGE_TOOLS, ['nope']), null);
  assert.equal(resolveTool(IMAGE_TOOLS, ['face-swap', 'extra']), null);
});

test('a tool without a panel resolves to null', () => {
  const tools = [{ slug: 'later', label: 'Later', layout: 'panel', hasPanel: false }] as const;
  assert.equal(resolveTool(tools, ['later']), null);
});

test('toolHref', () => {
  assert.equal(toolHref('/image', ''), '/image');
  assert.equal(toolHref('/image', 'face-swap'), '/image/face-swap');
});

test('Edit and Character are the full-width Image tools', () => {
  assert.deepEqual(fullLayoutHrefs(IMAGE_BASE, IMAGE_TOOLS), ['/image/edit', '/image/character']);
});

test('every entry with hasPanel has a loader, and no loader lacks an entry', () => {
  const withPanel = IMAGE_TOOLS.filter((t) => t.hasPanel).map((t) => t.slug).sort();
  assert.deepEqual(Object.keys(IMAGE_PANEL_LOADERS).sort(), withPanel);
});
