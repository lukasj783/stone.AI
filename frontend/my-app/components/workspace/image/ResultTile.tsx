"use client";
/* eslint-disable @next/next/no-img-element -- results are provider URLs or local uploads; tiles load them lazily */

import React, { useState } from 'react';
import { Download, Expand, Loader } from 'lucide-react';
import { cn } from '@/lib/utils';
import { aspectRatioValue } from '@/lib/workspace/image-files';

/** Width over height of the requested size ("16:9", "Classic (4:3)"), or a number. */
type Ratio = string | number | undefined;

const ratioOf = (ratio: Ratio) => (typeof ratio === 'number' && ratio > 0 ? ratio : aspectRatioValue(typeof ratio === 'string' ? ratio : undefined));

/**
 * One generated image in a tool's results: never cropped (the tile takes the image's real
 * shape once it loads), with Open and Download on hover and keyboard focus.
 */
export function ResultTile({
  url,
  alt,
  ratio,
  onOpen,
  onDownload,
  selected = false,
  children,
  className,
}: {
  url: string;
  alt: string;
  /** Shape to use until the image loads; the image's own shape replaces it. */
  ratio?: Ratio;
  onOpen: () => void;
  onDownload?: () => void;
  /** Highlights the tile, e.g. the result currently on the canvas. */
  selected?: boolean;
  /** Extra hover actions, next to Open and Download. */
  children?: React.ReactNode;
  className?: string;
}) {
  const [loaded, setLoaded] = useState<number | null>(null);
  const shape = loaded ?? ratioOf(ratio);

  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-xl border bg-zinc-950 transition-colors',
        selected ? 'border-violet-500 ring-2 ring-violet-500/30' : 'border-zinc-800 hover:border-zinc-600',
        className,
      )}
      style={{ aspectRatio: shape }}
    >
      <button type="button" onClick={onOpen} aria-label={`Open ${alt}`} className="absolute inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500">
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth && naturalHeight) setLoaded(naturalWidth / naturalHeight);
          }}
          className="h-full w-full object-contain"
        />
      </button>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end gap-1.5 bg-linear-to-b from-black/60 to-transparent p-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <span className="pointer-events-auto flex gap-1.5">
          {children}
          {onDownload && (
            <button type="button" onClick={onDownload} aria-label={`Download ${alt}`} title="Download" className="rounded-lg bg-black/70 p-1.5 text-white hover:bg-black">
              <Download size={14} aria-hidden />
            </button>
          )}
          <button type="button" onClick={onOpen} aria-label={`Open ${alt} full size`} title="Open" className="rounded-lg bg-black/70 p-1.5 text-white hover:bg-black">
            <Expand size={14} aria-hidden />
          </button>
        </span>
      </div>
    </div>
  );
}

/** A placeholder in the requested shape while a result is being made. */
export function ResultSkeleton({ ratio, label, progress, className }: {
  ratio?: Ratio;
  label?: string;
  /** 0 to 100, when known. */
  progress?: number;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label ?? 'Generating'}
      className={cn('relative flex flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-500', className)}
      style={{ aspectRatio: ratioOf(ratio) }}
    >
      <div className="absolute inset-0 animate-pulse bg-linear-to-br from-zinc-900 via-zinc-800/60 to-zinc-900" aria-hidden />
      <Loader size={20} className="relative animate-spin" aria-hidden />
      {label && <span className="relative text-xs font-medium">{label}</span>}
      {progress !== undefined && (
        <div className="relative h-1 w-2/3 overflow-hidden rounded-full bg-zinc-800" aria-hidden>
          <div className="h-full bg-violet-500 transition-all" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </div>
      )}
    </div>
  );
}

/** A results area with nothing in it yet. */
export function ResultsEmpty({ icon, title, hint }: { icon: React.ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-800 p-6 text-center text-zinc-500">
      <span className="text-zinc-600" aria-hidden>{icon}</span>
      <p className="text-sm font-semibold text-zinc-400">{title}</p>
      {hint && <p className="max-w-xs text-xs">{hint}</p>}
    </div>
  );
}
