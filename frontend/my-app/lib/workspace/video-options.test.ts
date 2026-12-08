import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pickOption, resolutionOptions } from './video-options.ts';

test('pickOption keeps a value the model offers', () => {
  assert.equal(pickOption('4k', ['720p', '1080p', '4k'], '720p'), '4k');
});

test('pickOption falls back to the preferred value when the model drops the current one', () => {
  assert.equal(pickOption('4k', ['480p', '720p', '1080p'], '720p'), '720p');
});

test('pickOption falls back to the first option when the preferred one is missing too', () => {
  assert.equal(pickOption('4:3', ['9:16', '21:9'], '16:9'), '9:16');
});

test('resolutionOptions labels 4k as 4K and leaves the rest alone', () => {
  assert.deepEqual(resolutionOptions(['720p', '4k']), [
    { value: '720p', label: '720p' },
    { value: '4k', label: '4K' },
  ]);
});
