import type { ToolEntry } from './types';

export const IMAGE_BASE = '/image';

/**
 * The Image section's tools, in menu order. Plain data so the server route,
 * the client frame and Node tests can all load it. A tool with
 * `hasPanel: false` still has its own page under app/(dashboard)/image/<slug>.
 */
export const IMAGE_TOOLS: readonly ToolEntry[] = [
  { slug: '', label: 'Image Home', layout: 'panel', hasPanel: true },
  { slug: 'create', label: 'Create Image', layout: 'panel', hasPanel: false },
  { slug: 'edit', label: 'Edit Image', layout: 'full', hasPanel: false },
  { slug: 'chat', label: 'Chat to Edit', layout: 'panel', hasPanel: false },
  { slug: 'face-swap', label: 'Face Swap', layout: 'panel', hasPanel: false },
  { slug: 'character', label: 'Character', layout: 'full', hasPanel: false },
  { slug: 'multiple-angle', label: 'Multiple Angle', layout: 'panel', hasPanel: false },
  { slug: 'upscale', label: 'Image Upscale', layout: 'panel', hasPanel: false },
  { slug: 'train', label: 'Train a Model', layout: 'panel', hasPanel: false },
];
