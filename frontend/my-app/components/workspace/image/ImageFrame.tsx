"use client";
import React from 'react';
import WorkspaceFrame from '../WorkspaceFrame';
import { IMAGE_BASE, IMAGE_TOOLS } from '@/lib/workspace/image-tools';
import { IMAGE_PANEL_LOADERS } from '@/lib/workspace/image-panels';

/** Loads every Image panel's code in the background; defined here so its identity is stable. */
function preloadImagePanels() {
  for (const load of Object.values(IMAGE_PANEL_LOADERS)) void load();
}

export default function ImageFrame({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceFrame title="Image Controls" base={IMAGE_BASE} tools={IMAGE_TOOLS} preload={preloadImagePanels}>
      {children}
    </WorkspaceFrame>
  );
}
