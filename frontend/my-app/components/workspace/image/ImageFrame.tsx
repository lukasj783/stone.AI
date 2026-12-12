"use client";
import React from 'react';
import WorkspaceFrame from '../WorkspaceFrame';
import { IMAGE_TABS, IMAGE_TABS_LABEL } from './ImageTabs';
import { IMAGE_PANEL_LOADERS } from '@/lib/workspace/image-panels';
import { IMAGE_BASE, IMAGE_TOOLS } from '@/lib/workspace/image-tools';
import { fullLayoutHrefs } from '@/lib/workspace/resolve-tool';

/** Edit and Character: the tools that take the whole content area. */
const IMAGE_FULL_HREFS = fullLayoutHrefs(IMAGE_BASE, IMAGE_TOOLS);

/** Loads every Image panel's code in the background; defined here so its identity is stable. */
function preloadImagePanels() {
  for (const load of Object.values(IMAGE_PANEL_LOADERS)) void load();
}

export default function ImageFrame({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceFrame
      label={IMAGE_TABS_LABEL}
      tabs={IMAGE_TABS}
      preload={preloadImagePanels}
      fullHrefs={IMAGE_FULL_HREFS}
    >
      {children}
    </WorkspaceFrame>
  );
}
