"use client";
import React from 'react';
import WorkspaceFrame from '../WorkspaceFrame';
import { VIDEO_BASE, VIDEO_TOOLS, VIDEO_TOOL_GROUPS } from '@/lib/workspace/video-tools';
import { buildTabs } from '@/lib/workspace/tabs';

const VIDEO_TABS = buildTabs(VIDEO_BASE, VIDEO_TOOLS, VIDEO_TOOL_GROUPS);

/** The Video tab bar, kept mounted above every video page by video/layout.tsx. */
export default function VideoFrame({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceFrame label="Video tools" tabs={VIDEO_TABS}>
      {children}
    </WorkspaceFrame>
  );
}
