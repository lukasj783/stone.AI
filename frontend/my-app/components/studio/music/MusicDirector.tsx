"use client";

import React, { useState } from 'react';
import { Clapperboard, Loader2, Sparkles } from 'lucide-react';
import type { Direction, SectionDirection, Song } from '@/lib/api/music-video';
import { cn } from '@/lib/utils';
import { formatSongTime, sectionIndexAt, sectionNames, sectionType } from '@/lib/workspace/song-map';
import { SHOT_TYPES, type ShotType } from '@/lib/workspace/shot-plan';
import { EditableText } from './EditableText';

interface MusicDirectorProps {
  song: Song;
  time: number;
  onSeek: (time: number) => void;
  onChange: (direction: Direction) => void;
  /** Lets the director hear the song again, with what the user wants from the video. */
  onAsk: (note: string) => void;
  disabled: boolean;
}

/** What the song means and what the video could be, section by section, for the user to rewrite. */
export function MusicDirector({ song, time, onSeek, onChange, onAsk, disabled }: MusicDirectorProps) {
  const [note, setNote] = useState(song.director_note);
  const { direction, sections } = song;
  const { lyrics, director } = song.steps;
  // The director is last, so once the lyrics are settled a running analysis is waiting for it.
  const isListening = song.status === 'running' && director.status !== 'done' && lyrics.status !== 'waiting' && lyrics.status !== 'running';
  const names = sectionNames(sections);
  const current = sectionIndexAt(sections, time);

  function change(changes: Partial<Direction>) {
    if (!direction) return;
    // The API works out `is_outdated` itself.
    const { summary, genre, mood, themes, story, look, sections: ideas } = direction;
    onChange({ summary, genre, mood, themes, story, look, sections: ideas, ...changes });
  }

  function changeIdea(sectionId: string, changes: Partial<SectionDirection>) {
    if (!direction) return;
    change({ sections: direction.sections.map((idea) => (idea.section_id === sectionId ? { ...idea, ...changes } : idea)) });
  }

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/70">
      <div className="border-b border-zinc-800 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100"><Clapperboard className="h-4 w-4 text-violet-400" />Music director</h2>
        <p className="text-xs text-zinc-500">
          {direction ? 'A proposal for the video. Rewrite anything you would do differently.' : 'Listens to the song and proposes the video: its story, its look and an idea for every section.'}
        </p>
      </div>

      {direction && (
        <div className="space-y-4 px-4 py-4">
          {direction.is_outdated && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              You changed the sections or lyrics after this was written. Ask again below to bring it up to date.
            </p>
          )}
          <div>
            <p className="max-w-3xl text-sm leading-6 text-zinc-200">{direction.summary}</p>
            <p className="mt-1.5 text-xs text-zinc-500">{[direction.genre, direction.mood, ...direction.themes].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <EditableText label="Story" value={direction.story} rows={5} disabled={disabled} onSave={(story) => change({ story })} />
            <EditableText label="Look" value={direction.look} rows={5} disabled={disabled} onSave={(look) => change({ look })} />
          </div>
          <ul className="divide-y divide-zinc-800/80 border-y border-zinc-800/80">
            {sections.map((section, index) => {
              const idea = direction.sections.find((item) => item.section_id === section.id);
              return (
                <li key={section.id} className={cn('grid gap-x-4 gap-y-2 px-2 py-3 md:grid-cols-[11rem_minmax(0,1fr)]', index === current && 'bg-zinc-800/50')}>
                  <div>
                    <button type="button" onClick={() => onSeek(section.start)} title="Go to this section" className="text-left">
                      <span className="block text-sm font-semibold" style={{ color: sectionType(section.label).color }}>{names[index]}</span>
                      <span className="block font-mono text-xs tabular-nums text-zinc-500">{formatSongTime(section.start)} – {formatSongTime(section.end)}</span>
                    </button>
                    {idea && (
                      <select
                        value={idea.shot_type}
                        disabled={disabled}
                        aria-label={`Shot type of ${names[index]}`}
                        onChange={(event) => changeIdea(section.id, { shot_type: event.target.value as ShotType })}
                        className="mt-2 h-8 w-36 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-sm text-zinc-100 disabled:opacity-60"
                      >
                        {SHOT_TYPES.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
                      </select>
                    )}
                  </div>
                  {idea ? (
                    <div>
                      <p className="mb-1.5 text-xs leading-5 text-zinc-500">{[idea.mood, idea.meaning].filter(Boolean).join(' · ')}</p>
                      <EditableText label={`Idea for ${names[index]}`} hideLabel value={idea.idea} rows={3} disabled={disabled} onSave={(text) => changeIdea(section.id, { idea: text })} />
                    </div>
                  ) : (
                    <p className="self-center text-xs text-zinc-500">No idea yet: this section is new.</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <form
        className={cn('flex flex-col gap-3 px-4 pb-4 md:flex-row md:items-end', !direction && 'pt-4')}
        onSubmit={(event) => {
          event.preventDefault();
          onAsk(note);
        }}
      >
        <label className="flex-1 text-xs font-medium text-zinc-400">
          What do you want from the video? (optional)
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
            maxLength={2000}
            disabled={disabled}
            placeholder="For example: shot at the beach in Zanzibar at sunset, happy, with a group dance in the chorus"
            className="mt-1 w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm leading-6 text-zinc-200 placeholder:text-zinc-600 disabled:opacity-60"
          />
        </label>
        <button
          type="submit"
          disabled={disabled}
          title={direction ? 'Replaces the proposal above. One paid request.' : 'One paid request.'}
          className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-violet-500/60 px-4 text-sm font-semibold text-violet-200 hover:bg-violet-500/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isListening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {isListening ? 'Listening…' : direction ? 'Propose again' : 'Propose the video'}
        </button>
      </form>
    </section>
  );
}
