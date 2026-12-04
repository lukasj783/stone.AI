import type { ComponentType } from 'react';

/** `panel` tools sit beside the workspace's tool menu; `full` tools take the whole content area. */
export type ToolLayout = 'panel' | 'full';

export interface ToolEntry {
  /** URL segment after the section base; `''` is the section home. */
  slug: string;
  /** Text in the workspace's tool menu. */
  label: string;
  layout: ToolLayout;
  /** True once the tool is served by the workspace route; false while it is still its own page. */
  hasPanel: boolean;
}

export type PanelLoader = () => Promise<{ default: ComponentType }>;
