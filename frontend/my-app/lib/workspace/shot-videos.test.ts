import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCost, needsRender, renderCost, type RenderPrices, type ShotVideoStatus } from './shot-videos.ts';

const prices: RenderPrices = {
  lip_sync: { '480p': 0.0475, '720p': 0.095, '1080p': 0.19 },
  dance: { '480p': 0.095, '720p': 0.19, '1080p': 0.38 },
  animate: { '480p': 0.0475, '720p': 0.095, '1080p': 0.19 },
};

test('only drawn shots without a fitting clip need one', () => {
  const statuses: ShotVideoStatus[] = ['no_frame', 'ready', 'queued', 'rendering', 'complete', 'outdated', 'failed'];
  assert.deepEqual(statuses.filter((status) => needsRender({ status })), ['ready', 'outdated', 'failed']);
});

test('the cost adds up each shot with its own method and length', () => {
  const shots = [
    { status: 'ready', method: 'lip_sync', seconds: 5 },
    { status: 'ready', method: 'dance', seconds: 4 },
  ] as const;
  assert.equal(formatCost(renderCost(shots, prices, '720p')), '$1.24');
  assert.equal(formatCost(renderCost(shots, prices, '1080p')), '$2.47');
});

test('a cost is rounded up to the cent, but not because of binary fractions', () => {
  assert.equal(formatCost(0.2375), '$0.24');
  assert.equal(formatCost(0.19), '$0.19');
  assert.equal(formatCost(0.1 + 0.2), '$0.30');
  assert.equal(formatCost(0), '$0.00');
});
