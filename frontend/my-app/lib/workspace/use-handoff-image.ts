"use client";
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { HANDOFF_PARAM, fileNameFromUrl, readHandoffUrl } from './handoff';

type Loaded = { src: string; file: File; previewUrl: string } | { src: string; error: string };

export interface HandoffImage {
  /** The image sent to this tool, as a File ready for upload; null until loaded or when none was sent. */
  file: File | null;
  /** An object URL for showing `file`. Revoked when the tool unmounts. */
  previewUrl: string | null;
  loading: boolean;
  error: string | null;
}

/**
 * Loads the image another tool sent here with `?image=<url>` (see withImage).
 * Must render under a Suspense boundary, as useSearchParams requires.
 */
export function useHandoffImage(): HandoffImage {
  const src = readHandoffUrl(useSearchParams().get(HANDOFF_PARAM));
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!src) return;
    const controller = new AbortController();
    let previewUrl: string | null = null;
    (async () => {
      try {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        if (!blob.type.startsWith('image/')) throw new Error(`Not an image: ${blob.type}`);
        const file = new File([blob], fileNameFromUrl(src, blob.type), { type: blob.type });
        previewUrl = URL.createObjectURL(file);
        setLoaded({ src, file, previewUrl });
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error('Could not load the image sent to this tool', src, err);
        setLoaded({ src, error: "Couldn't load the image you sent here. Upload it instead." });
      }
    })();
    return () => {
      controller.abort();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [src]);

  // Ignore a result left over from an earlier address.
  const current = loaded && loaded.src === src ? loaded : null;
  return {
    file: current && 'file' in current ? current.file : null,
    previewUrl: current && 'previewUrl' in current ? current.previewUrl : null,
    loading: src !== null && current === null,
    error: current && 'error' in current ? current.error : null,
  };
}
