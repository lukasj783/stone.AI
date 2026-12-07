"use client";
import React, { lazy, Suspense } from 'react';
import { Loader } from 'lucide-react';
import { IMAGE_PANEL_LOADERS } from '@/lib/workspace/image-panels';

const PANELS = new Map(
  Object.entries(IMAGE_PANEL_LOADERS).map(([slug, load]) => [slug, lazy(load)] as const),
);

/** Renders one Image tool's panel, loading its code on first use. */
export default function ImageToolPanel({ slug }: { slug: string }) {
  const Panel = PANELS.get(slug);
  if (!Panel) throw new Error(`No panel for image tool "${slug}"`);

  return (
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
  );
}
