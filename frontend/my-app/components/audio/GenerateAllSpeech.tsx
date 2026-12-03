"use client";

import { useEffect, useId, useRef, useState } from 'react';
import type { JSX } from 'react';
import { AlertTriangle, AudioLines, CheckCircle2, Loader2, RotateCcw, Square, X } from 'lucide-react';
import {
  getSpeechBatchPreflight,
  isSpeechBatchActive,
  type SpeechBatch,
  type SpeechBatchPreflight,
} from '@/lib/api/speech-batches';

/** Rough seconds ElevenLabs takes per line; only used for the time estimate. */
const SECONDS_PER_LINE = 3;

const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

interface GenerateAllSpeechDialogProps {
  projectId: string;
  isStarting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Confirmation before a speech batch: lines to speak, lines skipped, characters, quota and time. */
export function GenerateAllSpeechDialog({ projectId, isStarting, onCancel, onConfirm }: GenerateAllSpeechDialogProps): JSX.Element {
  const [preflight, setPreflight] = useState<SpeechBatchPreflight | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const titleId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    getSpeechBatchPreflight(projectId)
      .then((result) => { if (!cancelled) setPreflight(result); })
      .catch((error) => { if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Failed to check the lines.'); });
    return () => { cancelled = true; };
  }, [projectId]);

  const nothingToDo = preflight !== null && preflight.lines_to_voice === 0;
  const blocked = preflight !== null && preflight.missing_voices.length > 0;
  const canStart = preflight !== null && !nothingToDo && !blocked;

  useEffect(() => {
    (canStart ? confirmRef.current : cancelRef.current)?.focus();
  }, [canStart, loadError]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isStarting) onCancel();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [isStarting, onCancel]);

  const estimatedSeconds = preflight ? (preflight.lines_to_voice * SECONDS_PER_LINE) / Math.max(1, preflight.concurrency) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-lg rounded-xl border border-zinc-700 bg-zinc-950 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="flex items-center gap-2 text-base font-semibold text-zinc-100">
            <AudioLines className="h-4 w-4 text-violet-400" aria-hidden />
            Generate speech for all scenes
          </h2>
          <button type="button" onClick={onCancel} disabled={isStarting} aria-label="Close" className="text-zinc-500 hover:text-zinc-200 disabled:opacity-50">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!preflight && !loadError && (
          <p className="mt-5 flex items-center gap-2 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking every scene&apos;s lines...
          </p>
        )}
        {loadError && <p className="mt-5 text-sm text-red-300">{loadError}</p>}

        {preflight && (
          <div className="mt-4 space-y-4 text-sm">
            {nothingToDo ? (
              <p className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="h-4 w-4" aria-hidden />
                Every line already has up-to-date audio.
              </p>
            ) : (
              <dl className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                  <dt className="text-[11px] text-zinc-500">Lines to speak</dt>
                  <dd className="mt-1 text-xl font-bold text-zinc-100">{preflight.lines_to_voice.toLocaleString()}</dd>
                  <dd className="mt-0.5 text-[11px] text-zinc-500">
                    {plural(preflight.scenes_to_voice, 'scene')}{preflight.lines_skipped > 0 ? ` · ${preflight.lines_skipped.toLocaleString()} done, skipped` : ''}
                  </dd>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                  <dt className="text-[11px] text-zinc-500">Characters</dt>
                  <dd className="mt-1 text-xl font-bold text-zinc-100">{preflight.estimated_characters.toLocaleString()}</dd>
                  <dd className="mt-0.5 text-[11px] text-zinc-500">
                    {preflight.quota_remaining === null ? 'quota unknown' : `${preflight.quota_remaining.toLocaleString()} left this month`}
                  </dd>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                  <dt className="text-[11px] text-zinc-500">Time (about)</dt>
                  <dd className="mt-1 text-xl font-bold text-zinc-100">~{formatDuration(estimatedSeconds)}</dd>
                  <dd className="mt-0.5 text-[11px] text-zinc-500">{preflight.concurrency} lines at once</dd>
                </div>
              </dl>
            )}

            {blocked && (
              <div className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs leading-5 text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <p>
                  Choose a voice for <span className="font-semibold">{preflight.missing_voices.join(', ')}</span> first
                  {preflight.missing_voices.includes('Narrator') ? ' (set the narrator voice for unattributed narration)' : ''}.
                </p>
              </div>
            )}

            {!nothingToDo && !blocked && preflight.quota_shortfall > 0 && (
              <div className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <p>
                  This needs about <span className="font-semibold">{preflight.quota_shortfall.toLocaleString()} more characters</span> than
                  your ElevenLabs plan has left this month. The batch stops when the quota runs out; lines spoken before then are kept,
                  and <span className="font-semibold">Retry failed</span> finishes the rest once the quota resets or you upgrade.
                </p>
              </div>
            )}

            {canStart && (
              <p className="text-xs leading-5 text-zinc-500">
                Lines from every scene are spoken in the background, {preflight.concurrency} at a time (your
                ELEVENLABS_MAX_CONCURRENCY). If ElevenLabs is busy, lines wait and retry. You can keep working or leave this page.
              </p>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} disabled={isStarting} className="h-9 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 hover:bg-zinc-900 disabled:opacity-50">
            {canStart ? 'Cancel' : 'Close'}
          </button>
          {canStart && (
            <button ref={confirmRef} type="button" onClick={onConfirm} disabled={isStarting} className="flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50">
              {isStarting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {isStarting ? 'Starting...' : preflight.quota_shortfall > 0 ? `Speak ${plural(preflight.lines_to_voice, 'line')} anyway` : `Speak ${plural(preflight.lines_to_voice, 'line')}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface SpeechBatchProgressProps {
  batch: SpeechBatch;
  isBusy: boolean;
  sceneTitle: (sceneId: string) => string;
  onCancel: () => void;
  onRetryFailed: () => void;
  onDismiss: () => void;
}

/** Live progress of a speech batch, with stop, retry and dismiss. */
export function SpeechBatchProgress({ batch, isBusy, sceneTitle, onCancel, onRetryFailed, onDismiss }: SpeechBatchProgressProps): JSX.Element {
  const active = isSpeechBatchActive(batch);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  const startedAt = batch.created_at ? Date.parse(batch.created_at) : NaN;
  const endedAt = !active && batch.completed_at ? Date.parse(batch.completed_at) : now;
  const elapsed = Number.isFinite(startedAt) ? formatDuration((endedAt - startedAt) / 1000) : null;

  const finished = batch.completed_lines + batch.failed_lines + batch.cancelled_lines;
  const percent = active ? Math.min(99, Math.round((finished / Math.max(1, batch.total_lines)) * 100)) : 100;
  const hasFailures = batch.failed_lines > 0 || batch.cancelled_lines > 0;

  let headline: string;
  if (active) headline = 'Generating speech for all scenes';
  else if (batch.status === 'cancelled') headline = 'Stopped';
  else if (!hasFailures) headline = `All ${plural(batch.total_lines, 'line')} spoken`;
  else headline = `${batch.completed_lines.toLocaleString()} of ${plural(batch.total_lines, 'line')} spoken`;

  const tone = active
    ? 'border-violet-500/30 bg-violet-500/5'
    : hasFailures || batch.status === 'cancelled'
      ? 'border-amber-500/30 bg-amber-500/5'
      : 'border-emerald-500/30 bg-emerald-500/5';

  return (
    <section aria-label="Speech generation progress" className={`mb-5 rounded-xl border px-4 py-3 ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            {active ? <Loader2 className="h-4 w-4 animate-spin text-violet-400" aria-hidden />
              : hasFailures || batch.status === 'cancelled' ? <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden />
                : <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden />}
            {headline}
            {elapsed && <span className="font-mono text-xs font-medium text-zinc-500">{active ? elapsed : `in ${elapsed}`}</span>}
          </p>
          <p className="mt-1 text-xs text-zinc-400" aria-live="polite">
            {batch.completed_lines.toLocaleString()}/{plural(batch.total_lines, 'line')} · {batch.characters_used.toLocaleString()} of ~{batch.estimated_characters.toLocaleString()} characters
            {batch.failed_lines > 0 && <span className="text-red-300"> · {plural(batch.failed_lines, 'line')} failed</span>}
            {batch.cancelled_lines > 0 && <span className="text-amber-300"> · {plural(batch.cancelled_lines, 'line')} not spoken</span>}
          </p>
          {batch.error_message && <p className="mt-1 text-xs text-amber-200">{batch.error_message}</p>}
          {!active && batch.failures.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-[11px] text-red-300/90">
              {batch.failures.slice(0, 3).map((failure) => (
                <li key={failure.block_id} className="truncate" title={failure.message}>{sceneTitle(failure.scene_id)}: {failure.message}</li>
              ))}
              {batch.failures.length > 3 && <li className="text-zinc-500">and {batch.failed_lines - 3} more</li>}
            </ul>
          )}
          {active && batch.runner === 'local' && (
            <p className="mt-1 text-[11px] text-zinc-500">
              Running inside the backend because Redis isn&apos;t running. Don&apos;t restart the backend until it finishes.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {active && (
            <button type="button" onClick={onCancel} disabled={isBusy} className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 hover:bg-zinc-900 disabled:opacity-50">
              <Square className="h-3 w-3" aria-hidden /> Stop
            </button>
          )}
          {!active && hasFailures && (
            <button type="button" onClick={onRetryFailed} disabled={isBusy} className="flex h-8 items-center gap-1.5 rounded-lg bg-amber-500/90 px-3 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50">
              <RotateCcw className="h-3 w-3" aria-hidden /> Retry failed
            </button>
          )}
          {!active && (
            <button type="button" onClick={onDismiss} aria-label="Dismiss" className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-label="Lines spoken" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={`h-full rounded-full transition-all duration-500 ${active ? 'bg-violet-500' : hasFailures ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${percent}%` }} />
      </div>
    </section>
  );
}
