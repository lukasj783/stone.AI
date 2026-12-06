import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_BASE, IMAGE_TOOLS, IMAGE_TOOL_GROUPS } from './image-tools.ts';
import { VIDEO_BASE, VIDEO_TOOLS, VIDEO_TOOL_GROUPS } from './video-tools.ts';
import { activeTabIndex, buildTabs } from './tabs.ts';
import type { ToolEntry } from './types.ts';

const tools: ToolEntry[] = [
  { slug: '', label: 'Home', layout: 'panel', hasPanel: true },
  { slug: 'a', label: 'Tool A', layout: 'panel', hasPanel: true },
  { slug: 'b', label: 'Tool B', layout: 'panel', hasPanel: false },
];

test('Image tabs: Home, Create, Edit (dropdown), Character, Train', () => {
  const tabs = buildTabs(IMAGE_BASE, IMAGE_TOOLS, IMAGE_TOOL_GROUPS);
  assert.deepEqual(tabs.map((t) => t.label), ['Home', 'Create', 'Edit', 'Character', 'Train']);
  assert.deepEqual(tabs[2].items.map((i) => i.label), [
    'Edit Image', 'Chat to Edit', 'Face Swap', 'Multiple Angle', 'Image Upscale',
  ]);
  assert.deepEqual(tabs[0].items, [{ label: 'Image Home', href: '/image' }]);
  assert.deepEqual(tabs[1].items, [{ label: 'Create Image', href: '/image/create' }]);
});

test('Video tabs: one per tool, linking to the existing pages', () => {
  const tabs = buildTabs(VIDEO_BASE, VIDEO_TOOLS, VIDEO_TOOL_GROUPS);
  assert.deepEqual(tabs.map((t) => t.label), [
    'Home', 'Text to Video', 'Image to Video', 'Elements to Video', 'Motion-Transfer & Lipsync',
  ]);
  assert.ok(tabs.every((t) => t.items.length === 1));
  assert.deepEqual(tabs.map((t) => t.items[0].href), [
    '/video', '/video/text-to-video', '/video/image-to-video', '/video/elements-to-video', '/video/video-to-video',
  ]);
  assert.equal(activeTabIndex(tabs, '/video/image-to-video'), 2);
});

test('buildTabs maps slugs to labels and hrefs', () => {
  const tabs = buildTabs('/x', tools, [{ label: 'Start', slugs: [''] }, { label: 'More', slugs: ['b', 'a'] }]);
  assert.deepEqual(tabs, [
    { label: 'Start', items: [{ label: 'Home', href: '/x' }] },
    { label: 'More', items: [{ label: 'Tool B', href: '/x/b' }, { label: 'Tool A', href: '/x/a' }] },
  ]);
});

test('buildTabs rejects unknown, duplicated and ungrouped tools', () => {
  assert.throws(() => buildTabs('/x', tools, [{ label: 'T', slugs: ['', 'a', 'b', 'nope'] }]), /unknown tool "nope"/);
  assert.throws(() => buildTabs('/x', tools, [{ label: 'T', slugs: ['', 'a', 'b'] }, { label: 'U', slugs: ['a'] }]), /"a" is in more than one tab/);
  assert.throws(() => buildTabs('/x', tools, [{ label: 'T', slugs: ['a'] }]), /in no tab: \(home\), b/);
});

test('activeTabIndex finds the tab holding the current page', () => {
  const tabs = buildTabs(IMAGE_BASE, IMAGE_TOOLS, IMAGE_TOOL_GROUPS);
  assert.equal(activeTabIndex(tabs, '/image'), 0);
  assert.equal(activeTabIndex(tabs, '/image/create'), 1);
  assert.equal(activeTabIndex(tabs, '/image/face-swap'), 2);
  assert.equal(activeTabIndex(tabs, '/image/chat'), 2);
  assert.equal(activeTabIndex(tabs, '/image/train'), 4);
  assert.equal(activeTabIndex(tabs, '/video'), -1);
});
