"use client";

import React, { useRef, useState } from 'react';
import { FileAudio, Loader2, Music, UploadCloud } from 'lucide-react';
import { LANGUAGES } from '@/components/audio/shared';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { uploadSong, type Song } from '@/lib/api/music-video';
import { asDisplayError } from '@/lib/api/errors';
import { cn } from '@/lib/utils';

const ACCEPT = 'audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac';
const MAX_BYTES = 200 * 1024 * 1024;

interface SongIntakeProps {
  projectId: string;
  /** The song being replaced; its lyrics and language are offered again. */
  current: Song | null;
  onUploaded: (song: Song) => void;
  onCancel?: () => void;
}

/** Choosing the song, with its lyrics and language, before anything paid runs. */
export function SongIntake({ projectId, current, onUploaded, onCancel }: SongIntakeProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [lyrics, setLyrics] = useState('');
  const [language, setLanguage] = useState(current?.language ?? '');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | Error | null>(null);

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    if (chosen.size > MAX_BYTES) {
      setError('The file is too large: the limit is 200 MB.');
      return;
    }
    setError(null);
    setFile(chosen);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file || isUploading) return;
    setIsUploading(true);
    setError(null);
    try {
      onUploaded(await uploadSong(projectId, file, lyrics, language));
    } catch (reason) {
      setError(asDisplayError(reason, 'Could not upload the song'));
      setIsUploading(false);
    }
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="flex flex-col">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              choose(event.dataTransfer.files[0]);
            }}
            disabled={isUploading}
            className={cn(
              'flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500',
              isDragging ? 'border-violet-400 bg-violet-500/10' : 'border-zinc-700 bg-zinc-950/60 hover:border-zinc-500',
            )}
          >
            {file ? <FileAudio className="h-7 w-7 text-violet-400" /> : <UploadCloud className="h-7 w-7 text-zinc-500" />}
            <span className="max-w-full truncate text-sm font-semibold text-zinc-100">{file ? file.name : 'Choose a song or drop it here'}</span>
            <span className="text-xs text-zinc-500">
              {file ? `${(file.size / 1024 / 1024).toFixed(1)} MB. Click to choose another.` : 'MP3, WAV, M4A, FLAC or OGG, 10 seconds to 10 minutes'}
            </span>
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            aria-label="Song file"
            onChange={(event) => {
              choose(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <label className="mt-4 block text-xs font-medium text-zinc-400">
            Language of the singing
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-200"
            >
              {LANGUAGES.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
            </select>
          </label>
        </div>

        <label className="flex flex-col text-xs font-medium text-zinc-400">
          <span className="flex items-baseline justify-between gap-2">
            <span>Lyrics (optional)</span>
            {current?.user_lyrics && !lyrics && (
              <button type="button" onClick={() => setLyrics(current.user_lyrics)} className="text-violet-300 hover:text-violet-200">Use the current lyrics</button>
            )}
          </span>
          <textarea
            value={lyrics}
            onChange={(event) => setLyrics(event.target.value)}
            placeholder={'[Verse 1]\nPaste the lyrics here, one sung line per row.\n\n[Chorus]\nHeadings like these help find the sections.'}
            className="mt-1 min-h-48 flex-1 resize-y rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm leading-6 text-zinc-200 placeholder:text-zinc-600"
          />
          <span className="mt-1.5 font-normal text-zinc-500">Pasted lyrics keep your spelling. Without them, the words are written down by ear.</span>
        </label>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} compact className="mt-4" />

      <div className="mt-5 flex items-center justify-end gap-3">
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={isUploading} className="h-9 rounded-lg px-4 text-sm text-zinc-400 hover:text-zinc-100 disabled:opacity-50">Cancel</button>
        )}
        <button
          type="submit"
          disabled={!file || isUploading}
          className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Music className="h-4 w-4" />}
          {isUploading ? 'Uploading…' : 'Analyse song'}
        </button>
      </div>
    </form>
  );
}
