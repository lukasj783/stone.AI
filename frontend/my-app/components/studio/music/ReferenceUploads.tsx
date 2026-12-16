"use client";

import React, { useRef, useState } from 'react';
import { Box, Loader2, MountainSnow, Palette, PersonStanding, Play, Plus, User, X, type LucideIcon } from 'lucide-react';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { addReference, removeReference, renameReference, type MusicVideoReference, type ReferenceKind } from '@/lib/api/music-video';
import { asDisplayError } from '@/lib/api/errors';

const PICTURES = 'image/png,image/jpeg,image/webp';
const MB = 1024 * 1024;

const KINDS: { kind: ReferenceKind; title: string; hint: string; icon: LucideIcon; accept: string; maxBytes: number }[] = [
  { kind: 'character', title: 'Artist and characters', hint: 'Clear, front-facing photos of people who agreed to be in the video', icon: User, accept: PICTURES, maxBytes: 20 * MB },
  { kind: 'location', title: 'Locations', hint: 'Places the video takes place in', icon: MountainSnow, accept: PICTURES, maxBytes: 20 * MB },
  { kind: 'object', title: 'Objects', hint: 'Cars, instruments, jewellery, outfits', icon: Box, accept: PICTURES, maxBytes: 20 * MB },
  { kind: 'style', title: 'Look and style', hint: 'Frames whose colour and light you like', icon: Palette, accept: PICTURES, maxBytes: 20 * MB },
  { kind: 'motion', title: 'Dance and motion', hint: 'One dancer, 2 to 45 seconds, MP4, MOV or WebM', icon: PersonStanding, accept: 'video/mp4,video/quicktime,video/webm', maxBytes: 50 * MB },
];

interface ReferenceUploadsProps {
  projectId: string;
  references: MusicVideoReference[];
  onChange: (update: (references: MusicVideoReference[]) => MusicVideoReference[]) => void;
}

/** Pictures and motion clips the video should use, grouped by what they show. */
export function ReferenceUploads({ projectId, references, onChange }: ReferenceUploadsProps) {
  const [uploading, setUploading] = useState<Partial<Record<ReferenceKind, number>>>({});
  const [error, setError] = useState<string | Error | null>(null);

  async function upload(kind: ReferenceKind, files: File[], maxBytes: number) {
    setError(null);
    const tooLarge = files.find((file) => file.size > maxBytes);
    if (tooLarge) setError(`${tooLarge.name} is too large: the limit is ${maxBytes / MB} MB.`);
    const count = (change: number) => setUploading((now) => ({ ...now, [kind]: (now[kind] ?? 0) + change }));
    const accepted = files.filter((file) => file.size <= maxBytes);
    count(accepted.length);
    for (const file of accepted) {
      try {
        const added = await addReference(projectId, kind, file);
        onChange((now) => [...now, added]);
      } catch (reason) {
        setError(asDisplayError(reason, `Could not upload ${file.name}`));
      }
      count(-1);
    }
  }

  async function rename(reference: MusicVideoReference, name: string) {
    onChange((now) => now.map((other) => (other.id === reference.id ? { ...other, name } : other)));
    try {
      await renameReference(projectId, reference.id, name);
    } catch (reason) {
      setError(asDisplayError(reason, 'Could not rename the reference'));
      onChange((now) => now.map((other) => (other.id === reference.id ? reference : other)));
    }
  }

  async function remove(reference: MusicVideoReference) {
    onChange((now) => now.filter((other) => other.id !== reference.id));
    try {
      await removeReference(projectId, reference.id);
    } catch (reason) {
      setError(asDisplayError(reason, 'Could not remove the reference'));
      onChange((now) => [...now, reference]);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/70">
      <div className="border-b border-zinc-800 px-4 py-3">
        <h2 className="text-sm font-semibold text-zinc-100">References</h2>
        <p className="text-xs text-zinc-500">Optional: who and what should appear in the video.</p>
      </div>
      <ErrorBanner error={error} onDismiss={() => setError(null)} compact className="mx-4 mt-3" />
      <div className="divide-y divide-zinc-800/70">
        {KINDS.map((group) => (
          <ReferenceGroup
            key={group.kind}
            {...group}
            references={references.filter((reference) => reference.kind === group.kind)}
            uploading={uploading[group.kind] ?? 0}
            onUpload={(files) => void upload(group.kind, files, group.maxBytes)}
            onRename={(reference, name) => void rename(reference, name)}
            onRemove={(reference) => void remove(reference)}
          />
        ))}
      </div>
    </section>
  );
}

interface ReferenceGroupProps {
  kind: ReferenceKind;
  title: string;
  hint: string;
  icon: LucideIcon;
  accept: string;
  references: MusicVideoReference[];
  uploading: number;
  onUpload: (files: File[]) => void;
  onRename: (reference: MusicVideoReference, name: string) => void;
  onRemove: (reference: MusicVideoReference) => void;
}

function ReferenceGroup({ kind, title, hint, icon: Icon, accept, references, uploading, onUpload, onRename, onRemove }: ReferenceGroupProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3 px-4 py-4 md:flex-row">
      <div className="md:w-56 md:shrink-0">
        <h3 className="flex items-center gap-2 text-sm font-medium text-zinc-200"><Icon className="h-4 w-4 text-violet-400" />{title}</h3>
        <p className="mt-1 text-xs leading-5 text-zinc-500">{hint}</p>
      </div>
      <ul className="flex flex-1 flex-wrap gap-3">
        {references.map((reference) => (
          <li key={reference.id} className="group w-28">
            <div className="relative h-28 w-28 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
              {kind === 'motion' ? (
                <button
                  type="button"
                  title="Play or pause"
                  aria-label={`Play or pause ${reference.name}`}
                  onClick={(event) => {
                    const video = event.currentTarget.querySelector('video');
                    if (video?.paused) void video.play().catch(() => undefined);
                    else video?.pause();
                  }}
                  className="relative block h-full w-full"
                >
                  <video src={reference.url} muted loop playsInline preload="metadata" className="h-full w-full object-cover" />
                  <span className="absolute bottom-1 left-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-zinc-100"><Play className="h-3 w-3" aria-hidden /></span>
                </button>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- user uploads on Supabase storage
                <img src={reference.url} alt={reference.name} loading="lazy" className="h-full w-full object-cover" />
              )}
              <button
                type="button"
                onClick={() => onRemove(reference)}
                aria-label={`Remove ${reference.name}`}
                className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-zinc-200 hover:bg-rose-600 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <input
              key={reference.name}
              defaultValue={reference.name}
              maxLength={80}
              aria-label={`Name of ${reference.name}`}
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (!name) event.target.value = reference.name;
                else if (name !== reference.name) onRename(reference, name);
              }}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
              className="mt-1 w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-zinc-300 hover:border-zinc-800 focus:border-violet-500 focus:outline-none"
            />
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            aria-label={`Add ${title.toLowerCase()}`}
            className="flex h-28 w-28 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-700 text-xs text-zinc-500 hover:border-zinc-500 hover:text-zinc-200"
          >
            {uploading > 0 ? <><Loader2 className="h-4 w-4 animate-spin" />Uploading {uploading}</> : <><Plus className="h-4 w-4" />Add</>}
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={accept}
            className="hidden"
            aria-label={`${title} files`}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length) onUpload(files);
            }}
          />
        </li>
      </ul>
    </div>
  );
}
