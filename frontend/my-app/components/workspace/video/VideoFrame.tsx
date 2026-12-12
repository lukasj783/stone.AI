"use client";
import React from 'react';
import { usePathname } from 'next/navigation';
import WorkspaceFrame from '../WorkspaceFrame';
import ToolGuideStrip from '../ToolGuideStrip';
import { VIDEO_BASE, VIDEO_TOOLS, VIDEO_TOOL_GROUPS } from '@/lib/workspace/video-tools';
import { buildTabs } from '@/lib/workspace/tabs';
import { VIDEO_TOOL_GUIDES, guidesByHref } from '@/lib/workspace/tool-guides';
import { toolHref } from '@/lib/workspace/resolve-tool';

const VIDEO_TABS = buildTabs(VIDEO_BASE, VIDEO_TOOLS, VIDEO_TOOL_GROUPS);

/** Each Video tool's guide, keyed by its tab's address. */
const VIDEO_GUIDES = guidesByHref(VIDEO_BASE, VIDEO_TOOL_GUIDES);

/**
 * The Video tab bar, kept mounted above every video page by video/layout.tsx,
 * with the current tool's guide strip above the page (not on Video Home).
 */
export default function VideoFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const tool = VIDEO_TOOLS.find((entry) => entry.slug && toolHref(VIDEO_BASE, entry.slug) === pathname);
  const guide = tool ? VIDEO_TOOL_GUIDES[tool.slug] : undefined;

  return (
    <WorkspaceFrame label="Video tools" tabs={VIDEO_TABS} guides={VIDEO_GUIDES}>
      {/* Keyed by tool so switching tools re-reads whether that guide was hidden. */}
      {tool && guide && <ToolGuideStrip key={`video-${tool.slug}`} slug={`video/${tool.slug}`} title={tool.label} guide={guide} />}
      {children}
    </WorkspaceFrame>
  );
}
