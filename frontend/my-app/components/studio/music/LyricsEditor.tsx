"use client";

import React, { useState } from 'react';
import { ClipboardPaste, MapPin, Trash2 } from 'lucide-react';
import type { Song } from '@/lib/api/music-video';
import { cn } from '@/lib/utils';
import { formatSongTime, lineIndexAt, stampLine, type LyricLine } from '@/lib/workspace/song-map';

interface LyricsEditorProps {
  song: Song;
  time: number;
  onSeek: (time: number) => void;
  onLinesChange: (lines: LyricLine[]) => void;
  /** Replaces all lines with pasted lyrics, timed from the words that were heard. */
  onPaste: (lyrics: string) => void;
  disabled: boolean;
}

/** The lyrics line by line with their times, to check by ear and correct. */
export function LyricsEditor({ song, time, onSeek, onLinesChange, onPaste, disabled }: LyricsEditorProps) {
  const [pasted, setPasted] = useState<string | null>(null);
  const lines = song.lyric_lines;
  const current = lineIndexAt(lines, time);
  // Before the singing has been heard no line has a time, which is nothing to fix by hand.
  const isHeard = song.steps.lyrics.status === 'done';
  const guesses = isHeard ? lines.filter((line) => !line.timed).length : 0;

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/70">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Lyrics</h2>
          <p className="text-xs text-zinc-500">
            {lines.length === 0 ? 'No lyrics yet' : `${lines.length} line${lines.length === 1 ? '' : 's'}`}
            {!isHeard && lines.length > 0 && ' · times come once the singing has been heard'}
            {guesses > 0 && <span className="text-amber-300"> · {guesses} not heard clearly: play the song and set {guesses === 1 ? 'its' : 'their'} time</span>}
          </p>
        </div>
        {pasted === null && (
          <button
            type="button"
            onClick={() => setPasted(song.user_lyrics || lines.map((line) => line.text).join('\n'))}
            disabled={disabled}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-700 px-3 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />{lines.length ? 'Replace lyrics' : 'Paste lyrics'}
          </button>
        )}
      </div>

      {pasted !== null ? (
        <div className="p-4">
          <textarea
            autoFocus
            value={pasted}
            onChange={(event) => setPasted(event.target.value)}
            aria-label="Lyrics"
            placeholder={'[Verse 1]\nOne sung line per row'}
            className="min-h-64 w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm leading-6 text-zinc-200 placeholder:text-zinc-600"
          />
          <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
            <p className="mr-auto text-xs text-zinc-500">
              {song.has_heard_words ? 'Times come from the words already heard, so this is free. Times you set by hand are replaced.' : 'The singing hasn’t been heard yet, so these lines will have no times.'}
            </p>
            <button type="button" onClick={() => setPasted(null)} className="h-8 px-3 text-sm text-zinc-400 hover:text-zinc-100">Cancel</button>
            <button
              type="button"
              onClick={() => { onPaste(pasted); setPasted(null); }}
              className="h-8 rounded-md bg-violet-600 px-3 text-sm font-semibold text-white hover:bg-violet-500"
            >
              Use these lyrics
            </button>
          </div>
        </div>
      ) : lines.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-zinc-500">
          {isHeard ? 'No singing was heard. Paste the lyrics, or leave this empty for an instrumental.' : 'Lyrics appear here once the song has been heard.'}
        </p>
      ) : (
        <ul className="max-h-[32rem] divide-y divide-zinc-800/60 overflow-y-auto">
          {lines.map((line, index) => (
            <li key={`${index}-${line.text}`} className={cn('group flex items-center gap-3 px-4 py-1.5', index === current && 'bg-violet-500/10')}>
              <button
                type="button"
                onClick={() => line.start !== null && onSeek(line.start)}
                disabled={line.start === null}
                title={line.start === null ? undefined : line.timed ? 'Play from here' : 'A guess: this line wasn’t heard clearly'}
                className={cn('w-16 shrink-0 text-left font-mono text-xs tabular-nums hover:text-white disabled:hover:text-inherit', line.timed ? 'text-zinc-400' : isHeard ? 'text-amber-300' : 'text-zinc-600')}
              >
                {line.start === null ? '–' : `${line.timed ? '' : '~'}${formatSongTime(line.start)}`}
              </button>
              <input
                defaultValue={line.text}
                disabled={disabled}
                aria-label={`Lyric line ${index + 1}`}
                onBlur={(event) => {
                  const text = event.target.value.trim();
                  if (!text) event.target.value = line.text;
                  else if (text !== line.text) onLinesChange(lines.map((other, i) => (i === index ? { ...other, text } : other)));
                }}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                className={cn('h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm hover:border-zinc-800 focus:border-violet-500 focus:bg-zinc-950 focus:outline-none', index === current ? 'text-white' : 'text-zinc-300')}
              />
              <button
                type="button"
                onClick={() => onLinesChange(stampLine(lines, index, time, song.duration))}
                disabled={disabled}
                title={`Start this line at the playhead (${formatSongTime(time)})`}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
              >
                <MapPin className="h-3 w-3" />Set time
              </button>
              <button
                type="button"
                onClick={() => onLinesChange(lines.filter((_, i) => i !== index))}
                disabled={disabled}
                aria-label={`Remove line ${index + 1}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-800 hover:text-rose-300 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
