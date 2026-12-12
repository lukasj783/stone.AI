import { IMAGE_BASE, IMAGE_TOOLS, IMAGE_TOOL_GROUPS } from '@/lib/workspace/image-tools';
import { buildTabs } from '@/lib/workspace/tabs';

/** The Image tab bar's name and tabs. ImageFrame shows it above every Image tool. */
export const IMAGE_TABS_LABEL = 'Image tools';
export const IMAGE_TABS = buildTabs(IMAGE_BASE, IMAGE_TOOLS, IMAGE_TOOL_GROUPS);
