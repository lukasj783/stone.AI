"use client";

import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ShotVideo, ShotVideos } from '@/lib/api/music-video';
import { cn } from '@/lib/utils';
import { formatCost, isRenderingStatus, renderCost, type RenderMethod, type VideoResolution } from '@/lib/workspace/shot-videos';
import { formatSongTime } from '@/lib/workspace/song-map';
import { TakePlayer } from './TakePlayer';

export const METHODS: readonly { id: RenderMethod; name: string; hint: string }[] = [
  { id: 'lip_sync', name: 'Lip sync', hint: 'The person in the frame sings this part of the song. Works best when the face is close and turned to the camera.' },
  { id: 'dance', name: 'Dance video', hint: 'The person in the frame does the moves of your dance video.' },
  { id: 'animate', name: 'Animate', hint: 'The frame comes to life from its description and camera move.' },
];

interface ShotVideoInspectorProps {
  shot: ShotVideo;
  data: ShotVideos;
  resolution: VideoResolution;
  /** A render is running, so nothing else can be started. */
  isBusy: boolean;
  onChoose: (method: RenderMethod | null, danceId: string | null) => void;
  onRender: () => void;
  onNavigate: (view: string) => void;
}

/** One shot: its clip with the song, how it is made, and what making it again costs. */
export function ShotVideoInspector({ shot, data, resolution, isBusy, onChoose, onRender, onNavigate }: ShotVideoInspectorProps) {
  const isRendering = isRenderingStatus(shot.status);
  const method = METHODS.find((item) => item.id === shot.method) ?? METHODS[2];
  const dance = data.dances.find((item) => item.id === shot.dance_id);

  return (
    <aside aria-label={`Shot ${shot.number}`} className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
      <div>
        <h2 className="text-base font-semibold text-zinc-50">Shot {shot.number} <span className="font-normal text-zinc-500">· {shot.section}</span></h2>
        <p className="mt-0.5 font-mono text-xs tabular-nums text-zinc-400">
          {formatSongTime(shot.start)} – {formatSongTime(shot.end)} · {(shot.end - shot.start).toFixed(1)} s
        </p>
      </div>

      {shot.video_url ? (
        <TakePlayer key={shot.video_url} videoUrl={shot.video_url} posterUrl={shot.frame_url} songUrl={data.song_url} start={shot.start} end={shot.end} />
      ) : shot.frame_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shot.frame_url} alt={`Storyboard frame of shot ${shot.number}`} className="aspect-video w-full rounded-lg bg-black object-contain" />
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-zinc-700 px-6 text-center text-sm text-zinc-400">
          This shot has no storyboard frame yet. Its video starts from that picture.
          <button type="button" onClick={() => onNavigate('storyboards')} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-500">Open storyboards</button>
        </div>
      )}

      {shot.message && (
        <p className={cn('rounded-lg border px-3 py-2 text-sm', shot.status === 'failed' ? 'border-red-500/30 bg-red-500/10 text-red-200' : 'border-amber-500/30 bg-amber-500/10 text-amber-200')}>
          {shot.message}
        </p>
      )}

      <p className="text-sm leading-6 text-zinc-300">{shot.description}</p>

      <fieldset disabled={isRendering}>
        <legend className="mb-1.5 text-xs font-medium text-zinc-400">How it is made</legend>
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
          {METHODS.map((item) => {
            const isMissing = item.id === 'dance' && data.dances.length === 0;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={shot.method === item.id}
                disabled={isMissing}
                title={isMissing ? 'Add a dance video on the Song page first' : undefined}
                onClick={() => onChoose(item.id, shot.dance_id)}
                className={cn('h-8 rounded-md text-sm disabled:cursor-not-allowed disabled:opacity-40', shot.method === item.id ? 'bg-zinc-800 font-semibold text-zinc-50' : 'text-zinc-400 hover:text-zinc-200')}
              >
                {item.name}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs leading-5 text-zinc-500">
          {method.hint}
          {shot.chosen_method && (
            <button type="button" onClick={() => onChoose(null, shot.dance_id)} className="ml-1 text-violet-300 hover:text-violet-200">Use the automatic choice</button>
          )}
        </p>
        {shot.method === 'lip_sync' && !data.has_vocals && (
          <p className="mt-1.5 text-xs leading-5 text-amber-300">The voice wasn&apos;t separated from the music, so the lips may be less exact. Run the analysis on the Song page again to fix that.</p>
        )}
        {shot.method === 'lip_sync' && shot.characters.length > 1 && (
          <p className="mt-1.5 text-xs leading-5 text-zinc-500">Only one person in the frame sings.</p>
        )}
        {shot.method === 'dance' && dance && (
          <DanceChoice key={dance.id} dances={data.dances} dance={dance} shot={shot} onChange={(id) => onChoose(shot.chosen_method, id)} />
        )}
      </fieldset>

      {shot.frame_url && (
        <button
          type="button"
          onClick={onRender}
          disabled={isBusy}
          title={isBusy && !isRendering ? 'Wait until the current render is finished' : undefined}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-violet-500/50 text-sm font-semibold text-violet-200 hover:bg-violet-500/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isRendering && <Loader2 className="h-4 w-4 animate-spin" />}
          {shot.status === 'rendering' ? 'Rendering…' : shot.status === 'queued' ? 'Waiting…' : `${shot.video_url ? 'Render again' : 'Render this shot'} · ${formatCost(renderCost([shot], data.prices, resolution))}`}
        </button>
      )}
    </aside>
  );
}

interface DanceChoiceProps {
  dances: ShotVideos['dances'];
  dance: ShotVideos['dances'][number];
  shot: ShotVideo;
  onChange: (id: string) => void;
}

function DanceChoice({ dances, dance, shot, onChange }: DanceChoiceProps) {
  const [size, setSize] = useState<{ isWide: boolean; seconds: number } | null>(null);
  return (
    <div className="mt-3 space-y-2">
      {dances.length > 1 && (
        <select value={dance.id} onChange={(event) => onChange(event.target.value)} aria-label="Dance video" className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 text-sm text-zinc-200">
          {dances.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      )}
      <video
        src={dance.url}
        muted
        controls
        playsInline
        preload="metadata"
        aria-label={`Dance video ${dance.name}`}
        onLoadedMetadata={({ currentTarget: video }) => setSize({ isWide: video.videoWidth > video.videoHeight, seconds: video.duration })}
        className="max-h-40 w-full rounded-lg bg-black"
      />
      {size && !size.isWide && (
        <p className="text-xs leading-5 text-amber-300">This dance video isn&apos;t wide, and the clip gets the shape of the dance video. Use one filmed in 16:9 to fill the picture.</p>
      )}
      {size && size.seconds < shot.seconds && (
        <p className="text-xs leading-5 text-amber-300">This dance video is shorter than the shot, so its moves are repeated.</p>
      )}
    </div>
  );
}
