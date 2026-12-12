import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StoryboardModelOption } from '../types/image-generation.ts';
import {
  groupByMaker,
  makerFromModelId,
  optionLabel,
  storyboardChoices,
  type ImageModelChoice,
} from './image-models.ts';

const choice = (id: string, name: string, maker: string, provider: ImageModelChoice['provider'] = 'wavespeed'): ImageModelChoice =>
  ({ id, name, maker, provider });

const storyboardOption = (id: string, label: string, family: string): StoryboardModelOption => ({
  id, label, family, max_images: 14, verified: true, page_url: '', notes: '', is_default: false,
});

test('makerFromModelId names the maker from the ID prefix', () => {
  assert.equal(makerFromModelId('openai/gpt-image-2.6-flare/edit', 'X'), 'OpenAI');
  assert.equal(makerFromModelId('google/nano-banana-2.1/edit', 'X'), 'Google');
  assert.equal(makerFromModelId('bytedance/seedream-v5.5/edit', 'X'), 'ByteDance');
});

test('makerFromModelId falls back for an unknown prefix', () => {
  assert.equal(makerFromModelId('acme/thing', 'Acme Family'), 'Acme Family');
  assert.equal(makerFromModelId('no-slash', 'Fallback'), 'Fallback');
});

test('groupByMaker keeps makers in order of first appearance', () => {
  const g1 = choice('g1', 'G1', 'Google');
  const b1 = choice('b1', 'B1', 'ByteDance');
  const g2 = choice('g2', 'G2', 'Google');
  assert.deepEqual(groupByMaker([g1, b1, g2]), [
    { maker: 'Google', models: [g1, g2] },
    { maker: 'ByteDance', models: [b1] },
  ]);
});

test('optionLabel adds the provider only when another model has the same name', () => {
  const replicate = choice('nanobanana2', 'Nano Banana 2', 'Google', 'replicate');
  const wavespeed = choice('google/nano-banana-2/text-to-image', 'Nano Banana 2', 'Google', 'wavespeed');
  const seedream = choice('seedream45', 'Seedream 4.5', 'ByteDance', 'replicate');
  const all = [replicate, wavespeed, seedream];
  assert.equal(optionLabel(replicate, all), 'Nano Banana 2 · Replicate');
  assert.equal(optionLabel(wavespeed, all), 'Nano Banana 2 · WaveSpeed');
  assert.equal(optionLabel(seedream, all), 'Seedream 4.5');
});

test('storyboardChoices turns storyboard options into WaveSpeed choices, skipping IDs already listed', () => {
  const options = [
    storyboardOption('google/nano-banana-2.1/edit', 'Nano Banana 2.1 Edit', 'Google Nano Banana'),
    storyboardOption('google/nano-banana-pro/edit', 'Nano Banana Pro Edit', 'Google Nano Banana'),
  ];
  assert.deepEqual(storyboardChoices(options, new Set(['google/nano-banana-pro/edit'])), [
    { id: 'google/nano-banana-2.1/edit', name: 'Nano Banana 2.1 Edit', maker: 'Google', provider: 'wavespeed', maxImages: 14 },
  ]);
});

test('storyboardChoices groups an unknown maker under its family', () => {
  const [only] = storyboardChoices([storyboardOption('acme/painter/edit', 'Painter Edit', 'Acme Painter')], new Set());
  assert.equal(only.maker, 'Acme Painter');
});
