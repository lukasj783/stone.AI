"use client";
import React from 'react';
import WorkspaceTabs from '../WorkspaceTabs';
import { IMAGE_BASE, IMAGE_TOOLS, IMAGE_TOOL_GROUPS } from '@/lib/workspace/image-tools';
import { buildTabs } from '@/lib/workspace/tabs';

export const IMAGE_TABS_LABEL = 'Image tools';
export const IMAGE_TABS = buildTabs(IMAGE_BASE, IMAGE_TOOLS, IMAGE_TOOL_GROUPS);

/**
 * The Image tab bar on its own, for tools that are still separate pages
 * (hasPanel: false). Remove it from a page when the tool moves into the
 * workspace route, whose frame already shows it.
 */
export default function ImageTabs() {
  return <WorkspaceTabs label={IMAGE_TABS_LABEL} tabs={IMAGE_TABS} />;
}
