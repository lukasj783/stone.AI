"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Clapperboard, ListMusic, Loader2, Pause, Play, Sparkles } from 'lucide-react';
import DeleteConfirmationModal from '@/components/ui/DeleteConfirmationModal';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import {
  applyShotPlan,
  getMusicVideoInputs,
  getShotPlan,
  planShots,
  saveShotPlan,
  type AppliedPlan,
  type MusicVideoReference,
  type Pacing,
  type PlanContent,
  type ShotPlan,
  type Song,
} from '@/lib/api/music-video';
import { asDisplayError } from '@/lib/api/errors';
import { cn } from '@/lib/utils';
import { shotIndexAt } from '@/lib/workspace/shot-plan';
import { formatSongTime } from '@/lib/workspace/song-map';
import { EditableText } from './EditableText';
import { PlanEntities } from './PlanEntities';
import { ShotInspector } from './ShotInspector';
import { ShotList, ShotStrip } from './ShotList';
import { useEditQueue } from './useEditQueue';
import { useSongPlayer } from './useSongPlayer';

const POLL_MS = 3000;

const PACINGS: { id: Pacing; name: string; hint: string }[] = [
  { id: 'calm', name: 'Calm', hint: 'Long shots, about 6 seconds' },
  { id: 'balanced', name: 'Balanced', hint: 'About 4 seconds a shot' },
  { id: 'fast', name: 'Fast', hint: 'Quick cuts, about 3 seconds' },
];

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`;

interface ShotPlanViewProps {
  projectId: string | null;
  onNavigate: (view: string) => void;
}

/** The music video as a list of shots cut to the song, to check and change before anything is drawn. */
export function ShotPlanView({ projectId, onNavigate }: ShotPlanViewProps) {
  if (!projectId) return <p className="p-8 text-sm text-zinc-500">Create or open a music video project first.</p>;
  return <ShotPlanWorkspace key={projectId} projectId={projectId} onNavigate={onNavigate} />;
}

interface Loaded {
  song: Song | null;
  references: MusicVideoReference[];
}

function ShotPlanWorkspace({ projectId, onNavigate }: { projectId: string; onNavigate: (view: string) => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [plan, setPlan] = useState<ShotPlan | null>(null);
  const [loadError, setLoadError] = useState<string | Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    Promise.all([getMusicVideoInputs(projectId), getShotPlan(projectId)])
      .then(([inputs, stored]) => {
        if (!isCurrent) return;
        setPlan(stored);
        setLoaded(inputs);
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (isCurrent) setLoadError(asDisplayError(reason, 'Could not load the shot plan'));
      });
    return () => { isCurrent = false; };
  }, [projectId, attempt]);

  // Planning carries on in the backend, so a failed check is simply tried again.
  const runningId = plan?.status === 'running' ? plan.plan_id : null;
  useEffect(() => {
    if (!runningId) return;
    let isCurrent = true;
    let timer = 0;
    const check = async () => {
      try {
        const stored = await getShotPlan(projectId);
        if (isCurrent) setPlan(stored);
      } catch {
        // Tried again below.
      }
      if (isCurrent) timer = window.setTimeout(check, POLL_MS);
    };
    timer = window.setTimeout(check, POLL_MS);
    return () => {
      isCurrent = false;
      window.clearTimeout(timer);
    };
  }, [projectId, runningId]);

  const song = loaded?.song ?? null;
  const canPlan = Boolean(song?.confirmed_at);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-6">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-zinc-100"><ListMusic className="h-6 w-6 text-violet-400" />Shot Plan</h1>
        <p className="mt-1 text-sm text-zinc-400">Every shot of the video at its exact time in the song. Nothing is drawn until you create the storyboards.</p>
      </header>

      <ErrorBanner error={loadError} onRetry={() => setAttempt((now) => now + 1)} className="rounded-lg" />

      {!loaded && !loadError && (
        <p className="flex min-h-72 items-center justify-center gap-3 text-sm text-zinc-500"><Loader2 className="h-5 w-5 animate-spin" />Loading the shot plan…</p>
      )}

      {loaded && !canPlan && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-4">
          <p className="flex-1 text-sm text-zinc-300">
            {song ? 'Check the song map and confirm it first. The shots are cut to its sections and beat.' : 'Start with the song: the shots are cut to its sections and beat.'}
          </p>
          <button type="button" onClick={() => onNavigate('song')} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
            Go to the song<ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {song && (canPlan || plan) && (
        <PlanForm key={`form-${plan?.plan_id}`} projectId={projectId} plan={plan} canPlan={canPlan} onPlanned={setPlan} />
      )}

      {song && plan && plan.shots.length > 0 && plan.status !== 'running' && (
        <PlanEditor key={plan.plan_id} projectId={projectId} song={song} plan={plan} references={loaded?.references ?? []} onPlanChange={setPlan} onNavigate={onNavigate} />
      )}
    </div>
  );
}

interface PlanFormProps {
  projectId: string;
  plan: ShotPlan | null;
  canPlan: boolean;
  onPlanned: (plan: ShotPlan) => void;
}

function PlanForm({ projectId, plan, canPlan, onPlanned }: PlanFormProps) {
  const [pacing, setPacing] = useState<Pacing>(plan?.pacing ?? 'balanced');
  const [note, setNote] = useState(plan?.note ?? '');
  const [isStarting, setIsStarting] = useState(false);
  const [askAgain, setAskAgain] = useState(false);
  const [error, setError] = useState<string | Error | null>(null);
  const isRunning = plan?.status === 'running';
  const hasShots = Boolean(plan?.shots.length);
  const isLocked = isRunning || isStarting || !canPlan;

  async function start() {
    setAskAgain(false);
    setIsStarting(true);
    setError(null);
    try {
      onPlanned(await planShots(projectId, pacing, note));
    } catch (reason) {
      setError(asDisplayError(reason, 'Could not plan the shots'));
    }
    setIsStarting(false);
  }

  return (
    <>
      <form
        className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (hasShots) setAskAgain(true);
          else void start();
        }}
      >
        <div className="grid gap-4 xl:grid-cols-[18rem_minmax(0,1fr)_auto] xl:items-end">
          <fieldset disabled={isLocked} className="self-start">
            <legend className="text-xs font-medium text-zinc-400">Cutting speed</legend>
            <div className="mt-1 grid grid-cols-3 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
              {PACINGS.map((option) => (
                <label key={option.id} title={option.hint} className={cn('cursor-pointer rounded-md px-2 py-1.5 text-center text-sm has-focus-visible:ring-2 has-focus-visible:ring-violet-500', pacing === option.id ? 'bg-zinc-800 font-semibold text-zinc-50' : 'text-zinc-400 hover:text-zinc-200')}>
                  <input type="radio" name="pacing" value={option.id} checked={pacing === option.id} onChange={() => setPacing(option.id)} className="sr-only" />
                  {option.name}
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-zinc-500">{PACINGS.find((option) => option.id === pacing)?.hint}; loud parts are cut faster.</p>
          </fieldset>
          <label className="self-start text-xs font-medium text-zinc-400">
            What do you want to see? (optional)
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={2000}
              disabled={isLocked}
              placeholder="For example: Asha sings on a rooftop at night, her friends dance in the chorus"
              className="mt-1 w-full resize-y rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm font-normal leading-6 text-zinc-200 placeholder:text-zinc-600 disabled:opacity-60"
            />
          </label>
          <button
            type="submit"
            disabled={isLocked}
            title="One paid request to the text model"
            className={cn(
              'inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 xl:mb-7',
              hasShots ? 'border border-violet-500/60 text-violet-200 hover:bg-violet-500/10' : 'bg-violet-600 text-white hover:bg-violet-500',
            )}
          >
            {isRunning || isStarting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {isRunning || isStarting ? 'Planning…' : hasShots ? 'Plan again' : 'Plan the shots'}
          </button>
        </div>
        {isRunning && <p role="status" className="mt-3 text-sm text-zinc-400">The whole song is being planned shot by shot. This can take a few minutes; you can leave this page.</p>}
      </form>

      <ErrorBanner error={error ?? (plan?.status === 'failed' ? plan.error_message : null)} onDismiss={error ? () => setError(null) : undefined} className="rounded-lg" />

      <DeleteConfirmationModal
        isOpen={askAgain}
        title="Plan the shots again?"
        message="A new plan replaces this one and your changes to it. It is one paid request. Storyboards you already made stay until you update them."
        confirmLabel="Plan again"
        cancelLabel="Keep this plan"
        onConfirm={() => void start()}
        onCancel={() => setAskAgain(false)}
      />
    </>
  );
}

interface PlanEditorProps {
  projectId: string;
  song: Song;
  plan: ShotPlan;
  references: MusicVideoReference[];
  onPlanChange: (update: (plan: ShotPlan | null) => ShotPlan | null) => void;
  onNavigate: (view: string) => void;
}

function PlanEditor({ projectId, song, plan, references, onPlanChange, onNavigate }: PlanEditorProps) {
  const [error, setError] = useState<string | Error | null>(null);
  const [selectedId, setSelectedId] = useState(plan.shots[0].id);
  const [tab, setTab] = useState<'shots' | 'story'>('shots');
  const [isApplying, setIsApplying] = useState(false);
  const [atStake, setAtStake] = useState<AppliedPlan | null>(null);
  const [missingPictures, setMissingPictures] = useState<string[]>([]);
  const { audioRef, time, isPlaying, toggle, seek } = useSongPlayer(song.audio_url, setError);
  const { isSaving, enqueue, settled } = useEditQueue();

  const planId = plan.plan_id;
  const save = useCallback((edits: Partial<PlanContent>) => {
    onPlanChange((now) => now && { ...now, ...edits, is_changed: true });
    enqueue(async () => {
      try {
        return await saveShotPlan(projectId, planId, edits);
      } catch (reason) {
        setError(asDisplayError(reason, 'Could not save the shot plan'));
        // Show what is really stored instead of the edit that was refused.
        return getShotPlan(projectId).catch(() => null);
      }
    }, (stored) => { if (stored) onPlanChange(() => stored); });
  }, [projectId, planId, onPlanChange, enqueue]);

  async function apply(confirmed: boolean) {
    setIsApplying(true);
    setError(null);
    await settled();
    try {
      const result = await applyShotPlan(projectId, planId, confirmed);
      onPlanChange(() => result.plan);
      setAtStake(result.applied ? null : result);
      if (result.applied) setMissingPictures(result.pictures_missing);
    } catch (reason) {
      setAtStake(null);
      setError(asDisplayError(reason, 'Could not create the scenes'));
    }
    setIsApplying(false);
  }

  const selectedIndex = Math.max(0, plan.shots.findIndex((shot) => shot.id === selectedId));
  const current = shotIndexAt(plan.shots, time);
  const undescribed = plan.shots.filter((shot) => !shot.description).length;
  const isUpToDate = Boolean(plan.applied_at) && !plan.is_changed;

  const { shots } = plan;
  const select = useCallback((index: number) => {
    setTab('shots');
    setSelectedId(shots[index].id);
    seek(shots[index].start);
  }, [shots, seek]);

  return (
    <>
      <audio ref={audioRef} preload="metadata" className="hidden" onError={() => setError("The song couldn't be loaded for playback.")} />

      {plan.is_outdated && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          The song map changed after these shots were planned. Check that the cuts still fit, or plan again.
        </p>
      )}
      <ErrorBanner error={error} onDismiss={() => setError(null)} className="rounded-lg" />

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/70">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-zinc-800 px-4 py-3">
          <button
            type="button"
            onClick={toggle}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-600 text-white hover:bg-violet-500"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <p className="w-36 font-mono text-sm tabular-nums text-zinc-200">
            {formatSongTime(time)} <span className="text-zinc-500">/ {formatSongTime(song.duration)}</span>
          </p>
          <p className="min-w-0 flex-1 text-sm text-zinc-400" role="status">
            {count(plan.shots.length, 'shot')}
            {undescribed > 0 && <span className="text-amber-300"> · {undescribed} to describe</span>}
            {isSaving ? ' · Saving…' : isUpToDate ? <span className="text-emerald-400"> · Storyboards match this plan</span> : plan.applied_at ? ' · Changed since the storyboards were made' : ''}
          </p>
          {isUpToDate ? (
            <>
              <button type="button" onClick={() => onNavigate('characters')} className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-700 px-3 text-sm text-zinc-300 hover:border-zinc-500 hover:text-zinc-100">
                Characters
              </button>
              <button type="button" onClick={() => onNavigate('storyboards')} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
                Open storyboards<ArrowRight className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void apply(false)}
              disabled={isApplying || undescribed > 0}
              title={undescribed > 0 ? 'Describe every shot first' : 'Adds the cast, places, scenes and shots to the project. Free: no pictures are made yet.'}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isApplying ? <Loader2 className="h-4 w-4 animate-spin" /> : plan.applied_at ? <Check className="h-4 w-4" /> : <Clapperboard className="h-4 w-4" />}
              {plan.applied_at ? 'Update storyboards' : 'Create storyboards'}
            </button>
          )}
        </div>
        {isUpToDate && (
          <p className="border-b border-zinc-800 px-4 py-2.5 text-xs text-zinc-400">
            Next: make a character sheet for everyone in the cast, so they look the same in every shot. Then generate the frames in Storyboards, and turn them into clips in Video Clips.
            {missingPictures.length > 0 && <span className="text-amber-300"> The pictures of {missingPictures.join(', ')} couldn&apos;t be copied; add them on their own page.</span>}
          </p>
        )}
        <ShotStrip shots={plan.shots} song={song} time={time} selected={selectedIndex} onSelect={select} />
      </section>

      <div role="tablist" aria-label="Parts of the plan" className="flex gap-6 border-b border-zinc-800">
        {([['shots', 'Shots'], ['story', 'Story and cast']] as const).map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn('-mb-px border-b-2 pb-2.5 text-sm font-semibold', tab === id ? 'border-violet-500 text-zinc-50' : 'border-transparent text-zinc-400 hover:text-zinc-200')}
          >
            {name}
          </button>
        ))}
      </div>

      {tab === 'shots' ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <ShotList shots={plan.shots} song={song} current={current} selected={selectedIndex} onSelect={select} />
          <ShotInspector
            key={plan.shots[selectedIndex].id}
            plan={plan}
            song={song}
            index={selectedIndex}
            time={time}
            disabled={isApplying}
            onShotsChange={(shots) => save({ shots })}
          />
        </div>
      ) : (
        <section className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <EditableText label="Story" value={plan.concept} rows={4} disabled={isApplying} canBeEmpty onSave={(concept) => save({ concept })} />
            <EditableText label="Look of the whole video" value={plan.look} rows={4} disabled={isApplying} canBeEmpty onSave={(look) => save({ look })} />
          </div>
          <PlanEntities plan={plan} references={references} disabled={isApplying} onChange={save} />
        </section>
      )}

      <DeleteConfirmationModal
        isOpen={atStake !== null}
        title={plan.applied_at ? 'Update the storyboards?' : 'Replace what the project has?'}
        message={atStake ? `This removes ${[
          atStake.scenes_removed ? `${count(atStake.scenes_removed, 'scene')} that ${atStake.scenes_removed === 1 ? "isn't" : "aren't"} part of this plan, with ${atStake.scenes_removed === 1 ? 'its' : 'their'} script` : '',
          atStake.frames_removed ? `the pictures and videos of ${count(atStake.frames_removed, 'shot')} that changed or went` : '',
        ].filter(Boolean).join(', and ')}. Finished files stay in your asset library.` : ''}
        confirmLabel="Continue"
        cancelLabel="Cancel"
        isPending={isApplying}
        onConfirm={() => void apply(true)}
        onCancel={() => setAtStake(null)}
      />
    </>
  );
}
