import { useCallback, useEffect, useRef, useState } from 'react';
import { INITIAL_TIMELINE_STATE, type TimelineElement, type TimelineState } from '@/lib/types/layers.types';
import { clampMediaElementDuration, isFinitePositiveNumber } from './mediaUtils';
import type { UploadedAsset } from './types';
import {
  acceptsAsset,
  detachAudio as detachIn,
  duplicateElement as duplicateIn,
  editOf,
  newId,
  removeElement as removeIn,
  restoreEdit,
  splitElementAt,
  unlinkElement,
  withDuration,
  type TimelineEdit,
} from '@/lib/workspace/timeline-edit';

/** How many edits undo goes back. */
const HISTORY_LIMIT = 50;

/**
 * The timeline's state and its edits, with undo and redo.
 *
 * `edit` records one undo step and applies a change. A drag records one step when it starts
 * (`beginEdit`) and then moves with `edit(..., { record: false })`, so a whole drag undoes in
 * one go. `setTl` changes the state without recording, for the playhead, zoom and tool.
 */
export function useTimeline() {
  const [tl, setTl] = useState<TimelineState>(INITIAL_TIMELINE_STATE);
  const past = useRef<TimelineEdit[]>([]);
  const future = useRef<TimelineEdit[]>([]);
  // The history lives in refs; its sizes are state, for canUndo and canRedo.
  const [steps, setSteps] = useState({ back: 0, forward: 0 });
  const historyChanged = useCallback(() => setSteps({ back: past.current.length, forward: future.current.length }), []);
  const current = useRef(tl);
  useEffect(() => {
    current.current = tl;
  }, [tl]);

  const beginEdit = useCallback(() => {
    past.current = [...past.current, editOf(current.current)].slice(-HISTORY_LIMIT);
    future.current = [];
    historyChanged();
  }, [historyChanged]);

  const edit = useCallback((change: (prev: TimelineState) => TimelineState, { record = true }: { record?: boolean } = {}) => {
    if (record) beginEdit();
    setTl((prev) => {
      const next = change(prev);
      return next === prev ? prev : withDuration(next);
    });
  }, [beginEdit]);

  /** Forgets the history, as when another project's timeline is loaded. */
  const resetHistory = useCallback(() => {
    past.current = [];
    future.current = [];
    historyChanged();
  }, [historyChanged]);

  const undo = useCallback(() => {
    const previous = past.current.at(-1);
    if (!previous) return;
    past.current = past.current.slice(0, -1);
    future.current = [...future.current, editOf(current.current)];
    historyChanged();
    setTl((prev) => restoreEdit(prev, previous));
  }, [historyChanged]);

  const redo = useCallback(() => {
    const next = future.current.at(-1);
    if (!next) return;
    future.current = future.current.slice(0, -1);
    past.current = [...past.current, editOf(current.current)];
    historyChanged();
    setTl((prev) => restoreEdit(prev, next));
  }, [historyChanged]);

  /**
   * Puts an asset on a track at `startTime`, or after its last clip. A locked track still takes
   * new clips (its lock guards the ones on it), so a music video's song can go on its Song track.
   * Nothing when the track does not take the asset.
   */
  const addElementToTrack = useCallback((trackId: string, asset: UploadedAsset, startTime?: number) => {
    const track = current.current.tracks.find((t) => t.id === trackId);
    if (!track || !acceptsAsset(track, asset.type)) return;
    edit((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const usedEnd = t.elements.reduce((max, el) => Math.max(max, el.startTime + el.duration), 0);
        const element: TimelineElement = {
          id: newId('clip'),
          assetId: asset.id,
          assetUrl: asset.url,
          assetName: asset.name,
          assetType: asset.type,
          sourceDuration: isFinitePositiveNumber(asset.duration) ? asset.duration : undefined,
          startTime: startTime ?? usedEnd,
          duration: asset.duration ?? (asset.type === 'audio' ? 10 : 5),
          trimStart: 0,
          trimEnd: 0,
          volume: 100,
          speed: 1,
          fadeIn: 0,
          fadeOut: 0,
          opacity: 100,
          locked: false,
          textContent: asset.textContent,
        };
        return { ...t, elements: [...t.elements, element] };
      }),
    }));
  }, [edit]);

  const removeElement = useCallback((elementId: string) => edit((prev) => removeIn(prev, elementId)), [edit]);

  /** Cuts the clip at `time`, or at the playhead. */
  const splitElement = useCallback((elementId: string, time?: number) => {
    edit((prev) => splitElementAt(prev, elementId, time ?? prev.currentTime));
  }, [edit]);

  const duplicateElement = useCallback((elementId: string) => edit((prev) => duplicateIn(prev, elementId)), [edit]);

  /** Splits a video clip's sound onto an audio track, linked to the picture. */
  const detachAudio = useCallback((elementId: string) => edit((prev) => detachIn(prev, elementId)), [edit]);

  /** Lets a clip's linked parts move on their own. */
  const unlinkClip = useCallback((elementId: string) => edit((prev) => unlinkElement(prev, elementId)), [edit]);

  /** Changes a clip; a video or audio clip is kept within its source's length. */
  const updateElement = useCallback((elementId: string, updates: Partial<TimelineElement>, options?: { record?: boolean }) => {
    edit((prev) => ({
      ...prev,
      tracks: prev.tracks.map((track) => ({
        ...track,
        elements: track.elements.map((el) => (el.id === elementId ? clampMediaElementDuration({ ...el, ...updates }) : el)),
      })),
    }), options);
  }, [edit]);

  return {
    tl,
    setTl,
    canUndo: steps.back > 0,
    canRedo: steps.forward > 0,
    undo,
    redo,
    edit,
    beginEdit,
    resetHistory,
    addElementToTrack,
    removeElement,
    splitElement,
    duplicateElement,
    detachAudio,
    unlinkClip,
    updateElement,
  };
}
