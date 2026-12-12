"use client";
import React, { lazy, Suspense } from 'react';
import { Loader } from 'lucide-react';
import { IMAGE_PANEL_LOADERS } from '@/lib/workspace/image-panels';
import { IMAGE_TOOLS } from '@/lib/workspace/image-tools';
import { IMAGE_TOOL_GUIDES } from '@/lib/workspace/tool-guides';
import ToolGuideStrip from '@/components/workspace/ToolGuideStrip';

const PANELS = new Map(
  Object.entries(IMAGE_PANEL_LOADERS).map(([slug, load]) => [slug, lazy(load)] as const),
);

/**
 * Renders one Image tool's panel, loading its code on first use, with the tool's
 * guide above it. Home (the overview) and full-screen tools get no guide strip.
 */
export default function ImageToolPanel({ slug }: { slug: string }) {
  const Panel = PANELS.get(slug);
  if (!Panel) throw new Error(`No panel for image tool "${slug}"`);
  const tool = IMAGE_TOOLS.find((entry) => entry.slug === slug);
  const guide = IMAGE_TOOL_GUIDES[slug];
  const showGuide = Boolean(slug && tool?.layout === 'panel' && guide);

  return (
    <>
      {showGuide && tool && guide && <ToolGuideStrip key={slug} slug={slug} title={tool.label} guide={guide} />}
      <Suspense
        fallback={
          <div className="flex min-h-[400px] items-center justify-center">
            <Loader className="animate-spin text-zinc-500" />
          </div>
        }
      >
        {/* Panel comes from PANELS, built once at module scope, so it is stable across renders. */}
        {/* eslint-disable-next-line react-hooks/static-components */}
        <Panel />
      </Suspense>
    </>
  );
}
