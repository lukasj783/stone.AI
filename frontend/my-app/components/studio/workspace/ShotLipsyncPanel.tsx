"use client";

import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { LoaderCircle, Mic, X } from 'lucide-react';
import { getShotVoiceLines, lipsyncShot, type ShotVoiceLine } from '@/lib/api/video-generation';

const MATCH_LABEL: Record<ShotVoiceLine['match'], string> = {
  spoken_in_shot: 'Spoken in this shot',
  character_in_shot: 'Character in this shot',
  scene: 'Same scene',
};

interface ShotLipsyncPanelProps {
  projectId: string;
  shotId: string;
  onClose: () => void;
  /** Called after the synced clip became the shot's video. */
  onSynced: () => void | Promise<void>;
  onError: (error: Error | string) => void;
}

/**
 * Picks the voiced line to lip-sync onto a shot's clip. The line spoken in the
 * shot is listed first and preselected; the original clip is kept underneath.
 */
export function ShotLipsyncPanel({ projectId, shotId, onClose, onSynced, onError }: ShotLipsyncPanelProps): JSX.Element {
  const [lines, setLines] = useState<ShotVoiceLine[] | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  // The latest error callback, so a new function from the parent does not reload the lines.
  const onErrorRef = useRef(onError);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);

  useEffect(() => {
    let cancelled = false;
    setLines(null);
    getShotVoiceLines(projectId, shotId)
      .then((loaded) => {
        if (cancelled) return;
        setLines(loaded);
        setChosenId(loaded[0]?.voice_line_id ?? null);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setLines([]);
        onErrorRef.current(loadError instanceof Error ? loadError : "Failed to load the shot's voice lines.");
      });
    return () => { cancelled = true; };
  }, [projectId, shotId]);

  const sync = async () => {
    if (!chosenId) return;
    setIsSyncing(true);
    try {
      await lipsyncShot(projectId, shotId, chosenId);
      await onSynced();
    } catch (syncError) {
      onError(syncError instanceof Error ? syncError : 'Lip sync failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="space-y-3 border border-violet-500/30 bg-violet-500/5 p-3">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-xs font-semibold text-violet-200"><Mic className="h-3.5 w-3.5" />Lip sync a voice line</p>
        <button type="button" onClick={onClose} disabled={isSyncing} aria-label="Close lip sync" className="p-1 text-zinc-500 hover:text-zinc-200 disabled:opacity-50"><X className="h-3.5 w-3.5" /></button>
      </div>

      {lines === null ? (
        <p className="flex items-center gap-2 text-xs text-zinc-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Loading voice lines...</p>
      ) : lines.length === 0 ? (
        <p className="text-xs leading-5 text-zinc-400">This scene has no voiced lines yet. Generate them on the Voices page first.</p>
      ) : (
        <fieldset className="max-h-64 space-y-1.5 overflow-y-auto" disabled={isSyncing}>
          <legend className="sr-only">Voice line to lip-sync</legend>
          {lines.map((line) => (
            <label
              key={line.voice_line_id}
              className={`block cursor-pointer border p-2 text-xs ${chosenId === line.voice_line_id ? 'border-violet-400/60 bg-violet-500/10' : 'border-zinc-800 hover:border-zinc-700'}`}
            >
              <span className="flex items-start gap-2">
                <input
                  type="radio"
                  name={`lipsync-${shotId}`}
                  value={line.voice_line_id}
                  checked={chosenId === line.voice_line_id}
                  onChange={() => setChosenId(line.voice_line_id)}
                  className="mt-0.5 accent-violet-500"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="font-semibold text-zinc-200">{line.speaker || 'Speaker'}</span>
                    <span className={line.match === 'spoken_in_shot' ? 'text-emerald-300' : 'text-zinc-500'}>{MATCH_LABEL[line.match]}</span>
                    {line.duration_seconds != null && <span className="font-mono text-zinc-500">{line.duration_seconds.toFixed(1)}s</span>}
                  </span>
                  <span className="mt-1 block leading-5 text-zinc-300">{line.text}</span>
                </span>
              </span>
              {chosenId === line.voice_line_id && <audio className="mt-2 h-8 w-full" controls preload="none" src={line.audio_url} />}
            </label>
          ))}
        </fieldset>
      )}

      {lines && lines.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={!chosenId || isSyncing}
            className="inline-flex h-9 w-full items-center justify-center gap-2 bg-violet-600 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {isSyncing ? <><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Syncing... this can take a few minutes</> : <><Mic className="h-3.5 w-3.5" />Lip sync this line</>}
          </button>
          <p className="text-[11px] leading-4 text-zinc-500">The synced clip replaces the shot&apos;s video; the original is kept. Uses WaveSpeed credit.</p>
        </>
      )}
    </div>
  );
}
