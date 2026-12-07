import type { ToolEntry, ToolGroup } from './types';

export const VIDEO_BASE = '/video';

/**
 * The Video section's tools, in tab order. Each is still its own page under
 * app/(dashboard)/video/<slug> (hasPanel: false); video/layout.tsx shows the
 * tab bar above all of them.
 */
export const VIDEO_TOOLS: readonly ToolEntry[] = [
  { slug: '', label: 'Video Home', layout: 'panel', hasPanel: false },
  { slug: 'text-to-video', label: 'Text to Video', layout: 'panel', hasPanel: false },
  { slug: 'image-to-video', label: 'Image to Video', layout: 'panel', hasPanel: false },
  { slug: 'elements-to-video', label: 'Elements to Video', layout: 'panel', hasPanel: false },
  { slug: 'video-to-video', label: 'Motion-Transfer & Lipsync', layout: 'panel', hasPanel: false },
];

/** Five tools fit one row, so each gets its own tab. */
export const VIDEO_TOOL_GROUPS: readonly ToolGroup[] = [
  { label: 'Home', slugs: [''] },
  { label: 'Text to Video', slugs: ['text-to-video'] },
  { label: 'Image to Video', slugs: ['image-to-video'] },
  { label: 'Elements to Video', slugs: ['elements-to-video'] },
  { label: 'Motion-Transfer & Lipsync', slugs: ['video-to-video'] },
];
