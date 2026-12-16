"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, CircleAlert, CircleDashed, Loader2, Music, RefreshCw } from 'lucide-react';
import DeleteConfirmationModal from '@/components/ui/DeleteConfirmationModal';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import {
  analyseSong,
  getMusicVideoInputs,
  saveSong,
  type MusicVideoReference,
  type Song,
  type SongEdits,
  type SongStep,
} from '@/lib/api/music-video';
import { asDisplayError } from '@/lib/api/errors';
import type { SongSection } from '@/lib/workspace/song-map';
import { LyricsEditor } from './LyricsEditor';
import { MusicDirector } from './MusicDirector';
import { ReferenceUploads } from './ReferenceUploads';
import { SongIntake } from './SongIntake';
import { SongMap } from './SongMap';
import { useEditQueue } from './useEditQueue';
import { useSongPlayer } from './useSongPlayer';

const POLL_MS = 3000;

const STEPS: { id: SongStep; running: string; done: string }[] = [
  { id: 'vocals', running: 'Separating the voice from the music', done: 'Voice separated' },
  { id: 'structure', running: 'Finding the beat and the sections', done: 'Beat and sections found' },
  { id: 'lyrics', running: 'Timing the lyrics', done: 'Lyrics timed' },
  { id: 'director', running: 'The music director is listening', done: 'Video proposed' },
];

interface SongViewProps {
  projectId: string | null;
  onContinue: () => void;
}

/** Where a music video starts: the song, what was heard in it, and the references. */
export function SongView({ projectId, onContinue }: SongViewProps) {
  if (!projectId) return <p className="p-8 text-sm text-zinc-500">Create or open a music video project first.</p>;
  return <SongWorkspace projectId={projectId} onContinue={onContinue} />;
}

function SongWorkspace({ projectId, onContinue }: { projectId: string; onContinue: () => void }) {
  const [song, setSong] = useState<Song | null>(null);
  const [references, setReferences] = useState<MusicVideoReference[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isReplacing, setIsReplacing] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    getMusicVideoInputs(projectId)
      .then((inputs) => {
        if (!isCurrent) return;
        setSong(inputs.song);
        setReferences(inputs.references);
        setLoadError(null);
        setIsLoaded(true);
      })
      .catch((reason: unknown) => {
        if (isCurrent) setLoadError(asDisplayError(reason, 'Could not load the song'));
      });
    return () => { isCurrent = false; };
  }, [projectId, attempt]);

  // While the song is being analysed, show each step's result as it comes in. A failed check is
  // simply tried again: the analysis carries on in the backend either way.
  const runningId = song?.status === 'running' ? song.run_id : null;
  useEffect(() => {
    if (!runningId) return;
    let isCurrent = true;
    let timer = 0;
    const check = async () => {
      try {
        const inputs = await getMusicVideoInputs(projectId);
        if (isCurrent) setSong(inputs.song);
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

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-6">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-zinc-100"><Music className="h-6 w-6 text-violet-400" />Song</h1>
        <p className="mt-1 text-sm text-zinc-400">A music video starts from its song. Upload it, check what was heard, then confirm the song map.</p>
      </header>

      <ErrorBanner error={loadError} onRetry={() => setAttempt((now) => now + 1)} className="rounded-lg" />

      {!isLoaded && !loadError && (
        <p className="flex min-h-72 items-center justify-center gap-3 text-sm text-zinc-500"><Loader2 className="h-5 w-5 animate-spin" />Loading the song…</p>
      )}

      {isLoaded && (
        <>
          {song === null || isReplacing ? (
            <SongIntake
              projectId={projectId}
              current={song}
              onUploaded={(uploaded) => {
                setSong(uploaded);
                setIsReplacing(false);
              }}
              onCancel={song ? () => setIsReplacing(false) : undefined}
            />
          ) : (
            <AnalysedSong key={song.audio_url} projectId={projectId} song={song} onSongChange={setSong} onReplace={() => setIsReplacing(true)} onContinue={onContinue} />
          )}
          <ReferenceUploads projectId={projectId} references={references} onChange={setReferences} />
        </>
      )}
    </div>
  );
}

interface AnalysedSongProps {
  projectId: string;
  song: Song;
  onSongChange: (update: (song: Song | null) => Song | null) => void;
  onReplace: () => void;
  onContinue: () => void;
}

function AnalysedSong({ projectId, song, onSongChange, onReplace, onContinue }: AnalysedSongProps) {
  const [error, setError] = useState<string | Error | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [askAnalyseAgain, setAskAnalyseAgain] = useState(false);
  const [vocalsOnly, setVocalsOnly] = useState(false);
  const { audioRef, time, isPlaying, toggle, seek } = useSongPlayer(vocalsOnly && song.vocals_url ? song.vocals_url : song.audio_url, setError);

  // Edits are shown at once and saved in order.
  const { isSaving, enqueue, settled } = useEditQueue();

  const save = useCallback((edits: SongEdits, shown: Partial<Song> = {}) => {
    const runId = song.run_id;
    onSongChange((now) => now && { ...now, ...shown });
    enqueue(async () => {
      try {
        return await saveSong(projectId, runId, edits);
      } catch (reason) {
        setError(asDisplayError(reason, 'Could not save the song'));
        // Show what is really stored instead of the edit that was refused.
        return getMusicVideoInputs(projectId).then((inputs) => inputs.song, () => null);
      }
    }, (stored) => { if (stored) onSongChange(() => stored); });
  }, [projectId, song.run_id, onSongChange, enqueue]);

  async function analyse(options?: Parameters<typeof analyseSong>[1]) {
    setAskAnalyseAgain(false);
    setIsStarting(true);
    setError(null);
    // Buttons stay usable while an edit is saved (leaving a text box saves it, and disabling them
    // at that moment would swallow the click), so the analysis waits for the last edit here.
    await settled();
    try {
      const started = await analyseSong(projectId, options);
      onSongChange(() => started);
    } catch (reason) {
      setError(asDisplayError(reason, 'Could not analyse the song'));
    }
    setIsStarting(false);
  }

  const saveSections = (sections: SongSection[]) => save(
    { sections: sections.map(({ id, label, start }) => ({ id, label, start })) }, { sections },
  );

  const isRunning = song.status === 'running';
  const isUnfinished = !isRunning && STEPS.some((step) => song.steps[step.id].status !== 'done');
  const hasMap = song.sections.length > 0;
  const isLocked = isRunning || isStarting;
  const quiet = 'inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-700 px-3 text-sm text-zinc-300 hover:border-zinc-500 hover:text-zinc-100 disabled:opacity-40';

  return (
    <>
      <audio ref={audioRef} preload="metadata" className="hidden" onError={() => setError("The song couldn't be loaded for playback.")} />

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-zinc-100" title={song.file_name}>{song.file_name}</p>
          <p className="text-xs text-zinc-500" role="status">
            {isRunning ? 'Being analysed. This takes a few minutes; you can leave this page.'
              : isSaving ? 'Saving…'
                : song.confirmed_at ? <span className="text-emerald-400">Song map confirmed</span>
                  : hasMap ? 'Listen, correct what is wrong, then confirm.' : 'Not analysed yet'}
          </p>
        </div>
        {song.vocals_url && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" checked={vocalsOnly} onChange={(event) => setVocalsOnly(event.target.checked)} className="accent-violet-500" />
            Play voice only
          </label>
        )}
        <button type="button" onClick={onReplace} disabled={isStarting} className={quiet}>Replace song</button>
        {!isRunning && !isUnfinished && (
          <button type="button" onClick={() => setAskAnalyseAgain(true)} disabled={isLocked} className={quiet}><RefreshCw className="h-3.5 w-3.5" />Analyse again</button>
        )}
        {song.confirmed_at ? (
          <button type="button" onClick={onContinue} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
            Continue to the shot plan<ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => save({ confirmed: true })}
            disabled={isLocked || !hasMap}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Check className="h-4 w-4" />Confirm song map
          </button>
        )}
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} className="rounded-lg" />

      {(isRunning || isUnfinished) && (
        <StepList song={song} isStarting={isStarting} onRetry={isUnfinished ? () => void analyse() : null} />
      )}

      {hasMap && (
        <SongMap
          song={song}
          time={time}
          isPlaying={isPlaying}
          onToggle={toggle}
          onSeek={seek}
          onSectionsChange={saveSections}
          onTempoChange={(tempo) => save(tempo)}
          disabled={isLocked}
        />
      )}

      {(hasMap || song.lyric_lines.length > 0) && (
        <LyricsEditor
          song={song}
          time={time}
          onSeek={seek}
          onLinesChange={(lines) => save({ lyric_lines: lines }, { lyric_lines: lines })}
          onPaste={(lyrics) => save({ user_lyrics: lyrics })}
          disabled={isLocked}
        />
      )}

      {hasMap && (
        <MusicDirector
          key={song.run_id}
          song={song}
          time={time}
          onSeek={seek}
          onChange={(direction) => save({ direction }, { direction: { ...direction, is_outdated: song.direction?.is_outdated ?? false } })}
          onAsk={(note) => void analyse({ steps: ['director'], director_note: note })}
          disabled={isLocked}
        />
      )}

      <DeleteConfirmationModal
        isOpen={askAnalyseAgain}
        title="Analyse the song again?"
        message="All four steps run and are charged again, and your corrections to the sections, beat, lyric times and video proposal are replaced."
        confirmLabel="Analyse again"
        cancelLabel="Keep this one"
        onConfirm={() => void analyse()}
        onCancel={() => setAskAnalyseAgain(false)}
      />
    </>
  );
}

function StepList({ song, isStarting, onRetry }: { song: Song; isStarting: boolean; onRetry: (() => void) | null }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3">
      {song.error_message && <p className="mb-2 text-sm text-amber-200">{song.error_message}</p>}
      <ul className="space-y-2">
        {STEPS.map((step) => {
          const { status, message } = song.steps[step.id];
          return (
            <li key={step.id} className="flex items-start gap-2.5 text-sm">
              {status === 'done' ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-label="Done" />
                : status === 'running' ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-violet-400" aria-label="Running" />
                  : status === 'failed' ? <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-label="Failed" />
                    : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-zinc-600" aria-label="Waiting" />}
              <span className={status === 'waiting' ? 'text-zinc-500' : 'text-zinc-200'}>
                {status === 'done' ? step.done : step.running}
                {status === 'failed' && <span className="block text-xs text-amber-200/80">{message}{step.id === 'structure' && ' Until then the song is cut into plain 8-bar parts that you can name.'}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={isStarting}
          className="mt-3 inline-flex h-8 items-center gap-2 rounded-md bg-zinc-100 px-3 text-xs font-semibold text-zinc-900 hover:bg-white disabled:opacity-50"
        >
          {isStarting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}Run the unfinished steps
        </button>
      )}
    </div>
  );
}
