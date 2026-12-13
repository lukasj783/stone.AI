import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGE_BASE, IMAGE_TOOLS } from './image-tools.ts';
import { VIDEO_BASE, VIDEO_TOOLS } from './video-tools.ts';
import { IMAGE_TOOL_GUIDES, VIDEO_TOOL_GUIDES, guidesByHref, shouldPlayClip } from './tool-guides.ts';

/** Every guide in both workspaces, named "Image/<slug>" or "Video/<slug>". */
const ALL_GUIDES = [
  ...Object.entries(IMAGE_TOOL_GUIDES).map(([slug, guide]) => [`Image/${slug}`, guide] as const),
  ...Object.entries(VIDEO_TOOL_GUIDES).map(([slug, guide]) => [`Video/${slug}`, guide] as const),
];

test('one guide per Image tool, and none for tools that do not exist', () => {
  assert.deepEqual(Object.keys(IMAGE_TOOL_GUIDES).sort(), IMAGE_TOOLS.map((t) => t.slug).sort());
});

test('one guide per Video tool, and none for tools that do not exist', () => {
  assert.deepEqual(Object.keys(VIDEO_TOOL_GUIDES).sort(), VIDEO_TOOLS.map((t) => t.slug).sort());
});

test('every guide has a short summary, something needed, an output and one to three tips', () => {
  for (const [slug, guide] of ALL_GUIDES) {
    assert.ok(guide.summary.length > 0 && guide.summary.length <= 100, `summary of "${slug}"`);
    assert.ok(guide.needs.length >= 1, `needs of "${slug}"`);
    assert.ok(guide.gives.length > 0, `gives of "${slug}"`);
    assert.ok(guide.tips.length >= 1 && guide.tips.length <= 3, `tips of "${slug}"`);
  }
});

test('example pictures live under /images/tools/ and exist on disk', () => {
  for (const [slug, guide] of ALL_GUIDES) {
    for (const src of [guide.example?.after, guide.example?.before].filter(Boolean) as string[]) {
      assert.ok(src.startsWith('/images/tools/'), `${slug}: ${src}`);
      assert.ok(existsSync(join('public', src)), `${slug}: ${src} is missing from public/`);
    }
  }
});

test('clips live under /videos/tools/, are MP4 and exist on disk', () => {
  for (const [slug, guide] of ALL_GUIDES) {
    const clip = guide.example?.clip;
    if (!clip) continue;
    assert.ok(clip.startsWith('/videos/tools/') && clip.endsWith('.mp4'), `${slug}: ${clip}`);
    assert.ok(existsSync(join('public', clip)), `${slug}: ${clip} is missing from public/`);
  }
});

test('a clip plays only when it exists, is active, on screen, allowed to move and not broken', () => {
  const ok = { hasClip: true, active: true, inView: true, reducedMotion: false, failed: false };
  assert.equal(shouldPlayClip(ok), true);
  assert.equal(shouldPlayClip({ ...ok, hasClip: false }), false);
  assert.equal(shouldPlayClip({ ...ok, active: false }), false);
  assert.equal(shouldPlayClip({ ...ok, inView: false }), false);
  assert.equal(shouldPlayClip({ ...ok, reducedMotion: true }), false);
  assert.equal(shouldPlayClip({ ...ok, failed: true }), false);
});

test('Create, Chat to Edit and Edit Image use the existing example pictures', () => {
  assert.equal(IMAGE_TOOL_GUIDES.create.example?.after, '/images/tools/create-image.jpg');
  assert.equal(IMAGE_TOOL_GUIDES.chat.example?.after, '/images/tools/chat-image.jpg');
  assert.equal(IMAGE_TOOL_GUIDES.edit.example?.after, '/images/tools/edit-image.jpg');
});

test('tools that do not produce real results yet say so', () => {
  assert.match(IMAGE_TOOL_GUIDES.upscale.preview ?? '', /isn't connected yet/);
  assert.match(IMAGE_TOOL_GUIDES.train.preview ?? '', /isn't connected yet/);
  assert.equal(IMAGE_TOOL_GUIDES.create.preview, undefined);
});

test('guidesByHref keys guides by the address their tab links to', () => {
  const byHref = guidesByHref(IMAGE_BASE, IMAGE_TOOL_GUIDES);
  assert.equal(byHref['/image'], IMAGE_TOOL_GUIDES['']);
  assert.equal(byHref['/image/face-swap'], IMAGE_TOOL_GUIDES['face-swap']);
  assert.equal(Object.keys(byHref).length, IMAGE_TOOLS.length);
});

test('Multiple Angle does not promise that the 3D angle controls change the result', () => {
  // generateMultipleAngle sends only the image and prompt; the angle sliders drive the preview alone.
  const guide = IMAGE_TOOL_GUIDES['multiple-angle'];
  assert.doesNotMatch(guide.tips.join(' '), /3D preview/);
  assert.match(guide.preview ?? '', /angle controls aren't connected yet/);
});

test('every Video tool works, so none says it is not connected yet', () => {
  for (const slug of ['text-to-video', 'image-to-video', 'video-to-video']) {
    assert.equal(VIDEO_TOOL_GUIDES[slug].preview, undefined, slug);
  }
});

test('Image to Video asks for a start frame and a prompt, not speech', () => {
  const guide = VIDEO_TOOL_GUIDES['image-to-video'];
  assert.match(guide.needs.join(' '), /start frame/i);
  assert.match(guide.needs.join(' '), /prompt/i);
  assert.doesNotMatch(`${guide.summary} ${guide.needs.join(' ')}`, /\b(lip|voice|speech)\b/i);
});

test('video guides are keyed by the address their tab links to', () => {
  const byHref = guidesByHref(VIDEO_BASE, VIDEO_TOOL_GUIDES);
  assert.equal(byHref['/video'], VIDEO_TOOL_GUIDES['']);
  assert.equal(byHref['/video/video-to-video'], VIDEO_TOOL_GUIDES['video-to-video']);
});

test('every Video tool shows a generated example and loops a clip', () => {
  for (const [slug, guide] of Object.entries(VIDEO_TOOL_GUIDES)) {
    assert.ok(guide.example?.after, `Video/${slug} has a picture`);
    assert.ok(guide.example?.clip, `Video/${slug} has a clip`);
  }
});
