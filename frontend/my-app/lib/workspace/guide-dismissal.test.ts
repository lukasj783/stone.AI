import test from 'node:test';
import assert from 'node:assert/strict';
import { guideHiddenKey, hideGuide, isGuideHidden, type GuideStorage } from './guide-dismissal.ts';

const memory = (): GuideStorage => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const broken: GuideStorage = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
};

test('a guide is shown until hidden, per tool', () => {
  const storage = memory();
  assert.equal(isGuideHidden(storage, 'create'), false);
  hideGuide(storage, 'create');
  assert.equal(isGuideHidden(storage, 'create'), true);
  assert.equal(isGuideHidden(storage, 'face-swap'), false);
  assert.equal(guideHiddenKey('create'), 'tool-guide-hidden:create');
});

test('blocked or missing storage shows the guide and never throws', () => {
  assert.equal(isGuideHidden(broken, 'create'), false);
  assert.doesNotThrow(() => hideGuide(broken, 'create'));
  assert.equal(isGuideHidden(null, 'create'), false);
  assert.doesNotThrow(() => hideGuide(undefined, 'create'));
});
