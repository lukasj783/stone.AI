import type { ToolEntry, ToolGroup } from './types';

export const IMAGE_BASE = '/image';

/**
 * The Image section's tools, in menu order. Plain data so the server route,
 * the client frame and Node tests can all load it. Every tool is served by
 * the workspace route; its panel is listed in image-panels.ts.
 */
export const IMAGE_TOOLS: readonly ToolEntry[] = [
  { slug: '', label: 'Image Home', layout: 'panel', hasPanel: true },
  { slug: 'create', label: 'Create Image', layout: 'panel', hasPanel: true },
  { slug: 'edit', label: 'Edit Image', layout: 'full', hasPanel: true },
  { slug: 'chat', label: 'Chat to Edit', layout: 'panel', hasPanel: true },
  { slug: 'face-swap', label: 'Face Swap', layout: 'panel', hasPanel: true },
  { slug: 'character', label: 'Character', layout: 'full', hasPanel: true },
  { slug: 'multiple-angle', label: 'Multiple Angle', layout: 'panel', hasPanel: true },
  { slug: 'upscale', label: 'Image Upscale', layout: 'panel', hasPanel: true },
  { slug: 'train', label: 'Train a Model', layout: 'panel', hasPanel: true },
];

/** The Image tab bar. Every tool must sit in exactly one tab (buildTabs checks). */
export const IMAGE_TOOL_GROUPS: readonly ToolGroup[] = [
  { label: 'Home', slugs: [''] },
  { label: 'Create', slugs: ['create'] },
  { label: 'Edit', slugs: ['edit', 'chat', 'face-swap', 'multiple-angle', 'upscale'] },
  { label: 'Character', slugs: ['character'] },
  { label: 'Train', slugs: ['train'] },
];
