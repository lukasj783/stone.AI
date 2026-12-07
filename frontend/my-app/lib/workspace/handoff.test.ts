import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HANDOFF_TOOLS, fileNameFromUrl, readHandoffUrl, withImage } from './handoff.ts';

const IMG = 'https://cdn.example.com/out/abc 123.png?token=x&y=1';

test('withImage puts the image address in the query, encoded', () => {
  assert.equal(withImage('/image/upscale', IMG), '/image/upscale?image=' + encodeURIComponent(IMG));
});

test('readHandoffUrl round-trips what withImage wrote', () => {
  const href = withImage('/image/edit', IMG);
  const params = new URLSearchParams(href.split('?')[1]);
  assert.equal(readHandoffUrl(params.get('image')), IMG);
});

test('readHandoffUrl accepts http(s) and same-site paths only', () => {
  assert.equal(readHandoffUrl(null), null);
  assert.equal(readHandoffUrl(''), null);
  assert.equal(readHandoffUrl('http://x.test/a.jpg'), 'http://x.test/a.jpg');
  assert.equal(readHandoffUrl('/uploads/a.jpg'), '/uploads/a.jpg');
  assert.equal(readHandoffUrl('javascript:alert(1)'), null);
  assert.equal(readHandoffUrl('data:image/png;base64,AAAA'), null);
  assert.equal(readHandoffUrl('//evil.test/a.jpg'), null); // protocol-relative: another site
  assert.equal(readHandoffUrl('not a url'), null);
});

test('fileNameFromUrl keeps the last path segment, with a fallback', () => {
  assert.equal(fileNameFromUrl(IMG, 'image/png'), 'abc 123.png');
  assert.equal(fileNameFromUrl('https://x.test/render', 'image/webp'), 'render.webp');
  assert.equal(fileNameFromUrl('https://x.test/', 'image/jpeg'), 'image.jpeg');
  assert.equal(fileNameFromUrl('/a/b/photo.JPG', ''), 'photo.JPG');
});

test('the viewer offers Edit, Upscale, Face Swap and Multiple Angle', () => {
  assert.deepEqual(HANDOFF_TOOLS.map((t) => [t.label, t.href]), [
    ['Edit', '/image/edit'],
    ['Upscale', '/image/upscale'],
    ['Face Swap', '/image/face-swap'],
    ['Multiple Angle', '/image/multiple-angle'],
  ]);
});
