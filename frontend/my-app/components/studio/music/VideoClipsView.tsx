"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, Check, Clock, ImageOff, Loader2, Square, Video } from 'lucide-react';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { asDisplayError } from '@/lib/api/errors';
import { chooseRenderMethod, getShotVideos, renderShots, stopRender, type ShotVideo, type ShotVideos } from '@/lib/api/music-video';
import { cn } from '@/lib/utils';
import { formatCost, isRenderingStatus, needsRender, renderCost, type RenderMethod, type ShotVideoStatus, type VideoResolution } from '@/lib/workspace/shot-videos';
import { formatSongTime } from '@/lib/workspace/song-map';
import { METHODS, ShotVideoInspector } from './ShotVideoInspector';

const POLL_MS = 4000;

const RESOLUTIONS: readonly { id: VideoResolution; hint: string }[] = [
  { id: '480p', hint: 'Cheapest, to try things out' },
  { id: '720p', hint: 'Good for most videos' },
  { id: '1080p', hint: 'Sharpest, for the final video' },
];

const STATUSES: Record<ShotVideoStatus, { name: string; className: string; icon: typeof Check }> = {
  no_frame: { name: 'No frame yet', className: 'text-zinc-500', icon: ImageOff },
  ready: { name: 'Ready to render', className: 'text-zinc-300', icon: Video },
  queued: { name: 'Waiting', className: 'text-sky-300', icon: Clock },
  rendering: { name: 'Rendering', className: 'text-sky-300', icon: Loader2 },
  complete: { name: 'Done', className: 'text-emerald-400', icon: Check },
  outdated: { name: 'Out of date', className: 'text-amber-300', icon: AlertCircle },
  failed: { name: 'Failed', className: 'text-red-300', icon: AlertCircle },
};

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`;

interface VideoClipsViewProps {
  projectId: string | null;
  onNavigate: (view: string) => void;
}

/** Turns the drawn shots of a music video into clips, each with the model that fits it. */
export function VideoClipsView({ projectId, onNavigate }: VideoClipsViewProps) {
  if (!projectId) return <p className="p-8 text-sm text-zinc-500">Create or open a music video project first.</p>;
  return <VideoClips key={projectId} projectId={projectId} onNavigate={onNavigate} />;
}

function VideoClips({ projectId, onNavigate }: { projectId: string; onNavigate: (view: string) => void }) {
  const [data, setData] = useState<ShotVideos | null>(null);
  const [error, setError] = useState<string | Error | null>(null);
  const [resolution, setResolution] = useState<VideoResolution>('720p');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const isRendering = Boolean(data?.shots.some((shot) => isRenderingStatus(shot.status)));

  useEffect(() => {
    let isCurrent = true;
    const load = () => getShotVideos(projectId)
      .then((next) => { if (isCurrent) setData(next); })
      .catch((reason: unknown) => { if (isCurrent) setError(asDisplayError(reason, 'Could not load the video clips')); });
    if (!isRendering) void load();
    const timer = isRendering ? window.setInterval(() => void load(), POLL_MS) : undefined;
    return () => {
      isCurrent = false;
      window.clearInterval(timer);
    };
  }, [projectId, isRendering]);

  const run = useCallback(async (work: () => Promise<ShotVideos>, failure: string) => {
    setIsWorking(true);
    setError(null);
    try {
      setData(await work());
    } catch (reason) {
      setError(asDisplayError(reason, failure));
    }
    setIsWorking(false);
  }, []);

  const header = (
    <header>
      <h1 className="flex items-center gap-2.5 text-2xl font-semibold text-zinc-50"><Video className="h-5 w-5 text-violet-400" />Video Clips</h1>
      <p className="mt-1 text-sm text-zinc-400">Every shot becomes a clip: sung shots get lip sync, dance shots your dance video, the rest comes to life from its frame.</p>
    </header>
  );

  if (!data || data.shots.length === 0) {
    return (
      <div className="mx-auto w-full max-w-7xl space-y-5 px-6 py-6">
        {header}
        <ErrorBanner error={error} onDismiss={() => setError(null)} className="rounded-lg" />
        {!data && !error && <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" />Loading the shots…</p>}
        {data && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-6 py-10 text-center">
            <p className="text-sm text-zinc-300">There are no shots yet. Plan them from your song first, then choose &quot;Create storyboards&quot;.</p>
            <button type="button" onClick={() => onNavigate('shot_plan')} className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
              Open the shot plan<ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    );
  }

  const { shots } = data;
  const selected = shots.find((shot) => shot.shot_id === selectedId) ?? shots[0];
  const open = shots.filter(needsRender);
  const done = shots.filter((shot) => shot.status === 'complete').length;
  const undrawn = shots.filter((shot) => shot.status === 'no_frame').length;
  const inProgress = shots.filter((shot) => isRenderingStatus(shot.status));
  const waiting = inProgress.filter((shot) => shot.status === 'queued').length;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 px-6 py-6">
      {header}
      <ErrorBanner error={error} onDismiss={() => setError(null)} className="rounded-lg" />

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div role="group" aria-label="Resolution" className="flex gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
            {RESOLUTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={resolution === item.id}
                title={item.hint}
                onClick={() => setResolution(item.id)}
                className={cn('h-8 rounded-md px-3 text-sm', resolution === item.id ? 'bg-zinc-800 font-semibold text-zinc-50' : 'text-zinc-400 hover:text-zinc-200')}
              >
                {item.id}
              </button>
            ))}
          </div>
          <p role="status" className="min-w-48 flex-1 text-sm text-zinc-400">
            <span className="text-zinc-200">{done} of {shots.length}</span> clips done
            {inProgress.length > 0 && <span className="text-sky-300"> · {inProgress.length} being made</span>}
            {undrawn > 0 && <span> · {undrawn} without a frame</span>}
          </p>
          {isRendering ? (
            waiting > 0 && (
              <button
                type="button"
                onClick={() => void run(() => stopRender(projectId), 'Could not stop the render')}
                disabled={isWorking}
                title="Clips that are already being made still finish, and are charged"
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-700 px-4 text-sm text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5" />Stop the {count(waiting, 'waiting shot')}
              </button>
            )
          ) : open.length > 0 ? (
            <button
              type="button"
              onClick={() => void run(() => renderShots(projectId, resolution), 'Could not render the shots')}
              disabled={isWorking}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
            >
              {isWorking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
              Render {count(open.length, 'shot')} · {formatCost(renderCost(open, data.prices, resolution))}
            </button>
          ) : undrawn > 0 ? (
            <button type="button" onClick={() => onNavigate('storyboards')} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
              Draw the frames<ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" onClick={() => onNavigate('shot_list')} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
              Open the shot list<ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
        {!isRendering && open.length > 0 && done === 0 && (
          <p className="mt-2.5 text-xs text-zinc-500">Tip: render one sung shot first and check the lips, before you pay for all of them. Prices are WaveSpeed&apos;s list prices.</p>
        )}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <ul className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70">
          {shots.map((shot) => (
            <li key={shot.shot_id}><ShotRow shot={shot} isSelected={shot.shot_id === selected.shot_id} onSelect={() => setSelectedId(shot.shot_id)} /></li>
          ))}
        </ul>
        <ShotVideoInspector
          key={selected.shot_id}
          shot={selected}
          data={data}
          resolution={resolution}
          isBusy={isRendering || isWorking}
          onChoose={(method: RenderMethod | null, danceId) => void run(() => chooseRenderMethod(projectId, selected.shot_id, method, danceId), 'Could not save the choice')}
          onRender={() => void run(() => renderShots(projectId, resolution, [selected.shot_id]), 'Could not render the shot')}
          onNavigate={onNavigate}
        />
      </div>
    </div>
  );
}

function ShotRow({ shot, isSelected, onSelect }: { shot: ShotVideo; isSelected: boolean; onSelect: () => void }) {
  const status = STATUSES[shot.status];
  const Icon = status.icon;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={cn(
        'grid w-full grid-cols-[1.75rem_7rem_minmax(0,1fr)] items-center gap-x-3 px-4 py-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet-500',
        isSelected ? 'bg-violet-500/10' : 'hover:bg-zinc-800/40',
      )}
    >
      <span className="font-mono text-sm tabular-nums text-zinc-500">{shot.number}</span>
      <span className="flex aspect-video items-center justify-center overflow-hidden rounded-md bg-zinc-950 text-zinc-700">
        {shot.frame_url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={shot.frame_url} alt="" loading="lazy" className="h-full w-full object-cover" />
          : <ImageOff className="h-4 w-4" />}
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 text-sm leading-5 text-zinc-200">{shot.description}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-zinc-500">
          <span className="font-mono tabular-nums">{formatSongTime(shot.start)} · {(shot.end - shot.start).toFixed(1)} s</span>
          <span>{METHODS.find((method) => method.id === shot.method)?.name}</span>
          <span className={cn('flex items-center gap-1', status.className)}>
            <Icon className={cn('h-3 w-3', shot.status === 'rendering' && 'animate-spin')} />{status.name}
          </span>
        </span>
      </span>
    </button>
  );
}
