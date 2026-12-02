"use client";

import { useCallback, useEffect, useState } from 'react';
import {
  cancelSpeechBatch,
  getActiveSpeechBatch,
  getSpeechBatch,
  isSpeechBatchActive,
  retryFailedSpeechBatch,
  startSpeechBatch,
  type SpeechBatch,
} from '@/lib/api/speech-batches';

const POLL_MS = 3000;

/**
 * The project's "Generate speech for all scenes at once" batch: picks up a running one when the page loads
 * and checks its progress every few seconds until it ends.
 */
export function useSpeechBatch(
  projectId: string | null,
  onError: (error: Error | string) => void,
  /** Called with every progress update, so the page can refresh what changed. */
  onUpdate?: (batch: SpeechBatch) => void,
) {
  const [batch, setBatchState] = useState<SpeechBatch | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const active = isSpeechBatchActive(batch);
  const batchId = batch?.batch_id ?? null;
  const setBatch = useCallback((next: SpeechBatch | null) => {
    setBatchState(next);
    if (next) onUpdate?.(next);
  }, [onUpdate]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    getActiveSpeechBatch(projectId)
      .then((found) => { if (!cancelled) setBatch(found); })
      // No batch table yet (migration not applied) just means no batch is running.
      .catch(() => { if (!cancelled) setBatch(null); });
    return () => {
      cancelled = true;
      setBatchState(null);
    };
  }, [projectId, setBatch]);

  useEffect(() => {
    if (!projectId || !batchId || !active) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      getSpeechBatch(projectId, batchId)
        .then((next) => { if (!cancelled) setBatch(next); })
        .catch((error) => { if (!cancelled) onError(error instanceof Error ? error : 'Failed to refresh speech progress.'); });
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [projectId, batchId, active, onError, setBatch]);

  const run = useCallback(async (action: () => Promise<SpeechBatch>, fallback: string) => {
    setIsBusy(true);
    try {
      setBatch(await action());
      return true;
    } catch (error) {
      onError(error instanceof Error ? error : fallback);
      return false;
    } finally {
      setIsBusy(false);
    }
  }, [onError, setBatch]);

  const start = useCallback(
    () => (projectId ? run(() => startSpeechBatch(projectId), 'Failed to start generating all speech.') : Promise.resolve(false)),
    [projectId, run],
  );
  const cancel = useCallback(
    () => (projectId && batchId ? run(() => cancelSpeechBatch(projectId, batchId), 'Failed to stop the batch.') : Promise.resolve(false)),
    [projectId, batchId, run],
  );
  const retryFailed = useCallback(
    () => (projectId && batchId ? run(() => retryFailedSpeechBatch(projectId, batchId), 'Failed to retry the failed lines.') : Promise.resolve(false)),
    [projectId, batchId, run],
  );
  const dismiss = useCallback(() => setBatchState(null), []);

  return { batch, active, isBusy, start, cancel, retryFailed, dismiss };
}
