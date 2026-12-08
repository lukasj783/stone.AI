"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadVideoReference } from '@/lib/api/video-generation';
import { audioEnergy } from '@/lib/media/audio-energy';
import { trimMedia } from '@/lib/media/ffmpeg';
import { ENERGY_FRAME_SECONDS, bestWindowStart } from '@/lib/media/smart-trim';
import type { ReferenceItem, ReferenceKind } from '@/lib/workspace/video-references';

export interface ReferenceEntry extends ReferenceItem {
  /** A local object URL for the thumbnail or player. */
  previewUrl: string;
  /** Trimming failed, so the full file was sent. */
  trimFailed?: boolean;
}

/** The length of a video or audio file in seconds, or null when the browser cannot tell. */
function readMediaSeconds(src: string, kind: 'video' | 'audio'): Promise<number | null> {
  return new Promise((resolve) => {
    const media = document.createElement(kind);
    media.preload = 'metadata';
    media.onloadedmetadata = () => {
      if (Number.isFinite(media.duration)) {
        resolve(media.duration);
        return;
      }
      // Recorded WebM files often give no length until the player seeks past their end.
      media.ontimeupdate = () => {
        media.ontimeupdate = null;
        resolve(Number.isFinite(media.duration) ? media.duration : null);
      };
      media.currentTime = Number.MAX_SAFE_INTEGER;
    };
    media.onerror = () => resolve(null);
    media.src = src;
  });
}

async function fileSeconds(file: Blob, kind: 'video' | 'audio'): Promise<number | null> {
  const url = URL.createObjectURL(file);
  try {
    return await readMediaSeconds(url, kind);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface Source {
  original: File;
  /** The URL of the full file, once uploaded, so putting it back needs no second upload. */
  originalUrl?: string;
}

/**
 * Reference files for a text-to-video request. Images upload as soon as they are added. Videos
 * and audio first get their length and wait as "pending"; the page then sends them whole
 * (`upload`), or, for a file too long for the model, asks the user: `approveTrim` lets it be cut
 * to the best-sounding part (`trim`, see bestWindowStart), `restore` keeps or puts back the full file.
 */
export function useReferenceMedia() {
  const [items, setItems] = useState<ReferenceEntry[]>([]);
  const previews = useRef(new Map<string, string>());
  const sources = useRef(new Map<string, Source>());
  // Ids with a trim, restore or upload running, so a second call (StrictMode, a re-render) waits.
  const working = useRef(new Set<string>());

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  // Updates for a file removed while it works find nothing to change.
  const update = useCallback((id: string, patch: Partial<ReferenceEntry>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  /** Uploads `file` for `id`, then marks it ready with `patch`. */
  const send = useCallback(async (id: string, kind: ReferenceKind, file: File, patch: Partial<ReferenceEntry> = {}) => {
    update(id, { status: 'uploading' });
    try {
      const url = await uploadVideoReference(file, kind);
      update(id, { ...patch, status: 'ready', url });
      return url;
    } catch {
      update(id, { status: 'failed', url: undefined });
      return undefined;
    }
  }, [update]);

  const add = useCallback((kind: ReferenceKind, files: readonly File[]) => {
    for (const file of files) {
      const id = crypto.randomUUID();
      const previewUrl = URL.createObjectURL(file);
      previews.current.set(id, previewUrl);
      sources.current.set(id, { original: file });
      if (kind === 'image') {
        setItems((current) => [...current, { id, kind, name: file.name, status: 'uploading', previewUrl }]);
        void send(id, kind, file);
        continue;
      }
      setItems((current) => [...current, { id, kind, name: file.name, status: 'reading', previewUrl }]);
      void readMediaSeconds(previewUrl, kind).then((seconds) => update(id, { status: 'pending', seconds, originalSeconds: seconds }));
    }
  }, [send, update]);

  /** Sends a pending file whole. */
  const upload = useCallback((id: string, kind: ReferenceKind) => {
    const source = sources.current.get(id);
    if (!source || working.current.has(id)) return;
    working.current.add(id);
    void send(id, kind, source.original)
      .then((url) => { if (url) source.originalUrl = url; })
      .finally(() => working.current.delete(id));
  }, [send]);

  /** Cuts the file to `targetSeconds`, keeping its loudest stretch, and sends the cut. */
  const trim = useCallback((id: string, kind: 'video' | 'audio', targetSeconds: number) => {
    const source = sources.current.get(id);
    if (!source || working.current.has(id)) return;
    working.current.add(id);
    update(id, { status: 'trimming', trimFailed: false });
    void (async () => {
      try {
        const energy = await audioEnergy(source.original);
        const start = energy ? bestWindowStart(energy, ENERGY_FRAME_SECONDS, targetSeconds) : 0;
        const cut = await trimMedia(source.original, kind, start, targetSeconds);
        const seconds = (await fileSeconds(cut, kind)) ?? targetSeconds;
        await send(id, kind, cut, { seconds, trimmedFrom: start });
      } catch (error) {
        console.error('Could not trim the reference file', error);
        // Send the full file; the page shows why it is too long and offers to try again.
        setItems((current) => current.map((item) => (item.id === id
          ? { ...item, seconds: item.originalSeconds, trimmedFrom: undefined, keepOriginal: true, trimFailed: true }
          : item)));
        if (source.originalUrl) update(id, { status: 'ready', url: source.originalUrl });
        else {
          const url = await send(id, kind, source.original);
          if (url) source.originalUrl = url;
        }
      } finally {
        working.current.delete(id);
      }
    })();
  }, [send, update]);

  /**
   * Goes back to the full file. `manual` marks it as the user's choice, so it is not trimmed
   * again until they ask (`autoTrim`).
   */
  const restore = useCallback((id: string, kind: ReferenceKind, manual = false) => {
    const source = sources.current.get(id);
    if (!source || working.current.has(id)) return;
    setItems((current) => current.map((item) => (item.id === id
      ? { ...item, seconds: item.originalSeconds, trimmedFrom: undefined, keepOriginal: manual, trimFailed: false }
      : item)));
    if (source.originalUrl) {
      update(id, { status: 'ready', url: source.originalUrl });
      return;
    }
    working.current.add(id);
    void send(id, kind, source.original)
      .then((url) => { if (url) source.originalUrl = url; })
      .finally(() => working.current.delete(id));
  }, [send, update]);

  /** The user agreed to cut the file (or asked again after keeping it whole); the page then trims it. */
  const approveTrim = useCallback(
    (id: string) => update(id, { trimApproved: true, keepOriginal: false, trimFailed: false }),
    [update],
  );

  const remove = useCallback((id: string) => {
    const url = previews.current.get(id);
    if (url) URL.revokeObjectURL(url);
    previews.current.delete(id);
    sources.current.delete(id);
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  return { items, add, remove, upload, trim, restore, approveTrim };
}
