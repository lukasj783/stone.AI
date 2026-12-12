import type { StoryboardModelOption } from '../types/image-generation.ts'; // extension so `node --test` can load it

export type ImageProvider = 'replicate' | 'wavespeed';

/** One model an image tool can run: what the picker shows and what the request sends. */
export interface ImageModelChoice<Id extends string = string> {
  /** Sent as the request's `model`. */
  id: Id;
  name: string;
  /** Who made the model (Google, OpenAI, ...); the picker groups by it. */
  maker: string;
  /** Who runs it; requests go here. */
  provider: ImageProvider;
  /** One line on what the model is good at. */
  description?: string;
  /** A short badge after the name, such as NEW. */
  tag?: string;
  /** Most reference images the model takes, when known. */
  maxImages?: number;
}

const PROVIDER_NAMES: Record<ImageProvider, string> = { replicate: 'Replicate', wavespeed: 'WaveSpeed' };

const MAKERS_BY_PREFIX: Record<string, string> = {
  google: 'Google',
  openai: 'OpenAI',
  bytedance: 'ByteDance',
};

/** The maker named by a WaveSpeed-style ID ("openai/..."), or `fallback` for any other prefix. */
export function makerFromModelId(id: string, fallback: string): string {
  const slash = id.indexOf('/');
  return (slash > 0 && MAKERS_BY_PREFIX[id.slice(0, slash)]) || fallback;
}

/** Models grouped by maker, makers in order of first appearance. */
export function groupByMaker<M extends ImageModelChoice>(models: readonly M[]): { maker: string; models: M[] }[] {
  const groups = new Map<string, M[]>();
  for (const model of models) {
    const group = groups.get(model.maker);
    if (group) group.push(model);
    else groups.set(model.maker, [model]);
  }
  return Array.from(groups, ([maker, members]) => ({ maker, models: members }));
}

/** The model's name, plus its provider when another model in `all` has the same name. */
export function optionLabel(model: ImageModelChoice, all: readonly ImageModelChoice[]): string {
  const shared = all.some((other) => other !== model && other.name === model.name);
  return shared ? `${model.name} · ${PROVIDER_NAMES[model.provider]}` : model.name;
}

export function providerName(provider: ImageProvider): string {
  return PROVIDER_NAMES[provider];
}

/** The storyboard's WaveSpeed edit models as choices, leaving out IDs a tool already lists. */
export function storyboardChoices(
  options: readonly StoryboardModelOption[],
  existingIds: ReadonlySet<string>,
): ImageModelChoice[] {
  return options
    .filter((option) => !existingIds.has(option.id))
    .map((option) => ({
      id: option.id,
      name: option.label,
      maker: makerFromModelId(option.id, option.family),
      provider: 'wavespeed',
      maxImages: option.max_images,
    }));
}
