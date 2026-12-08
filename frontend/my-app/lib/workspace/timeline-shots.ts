/**
 * Bringing shot videos added from the Shot List onto the studio timeline.
 */

import type { TimelineElement, TimelineState } from '../types/layers.types';

/** A shot video on the project timeline, as GET /api/video/shot-list/timeline returns it. */
export interface ShotClip {
  timeline_item_id: string;
  shot_id: string | null;
  asset_id: string;
  url: string;
  start_time: number;
  duration: number;
  label: string;
}

/**
 * `state` with every clip it has not taken in before added to the end of its first video
 * track, in timeline order. Each clip is taken in once: one deleted from the timeline stays
 * deleted. `added` is how many were added; with none, `state` comes back unchanged.
 */
export function mergeShotClips(state: TimelineState, clips: readonly ShotClip[]): { state: TimelineState; added: number } {
  const imported = new Set(state.importedTimelineItemIds ?? []);
  const fresh = clips.filter((clip) => !imported.has(clip.timeline_item_id));
  const trackIndex = state.tracks.findIndex((track) => track.type === 'video');
  if (fresh.length === 0 || trackIndex < 0) return { state, added: 0 };

  const track = state.tracks[trackIndex];
  let end = track.elements.reduce((max, el) => Math.max(max, el.startTime + el.duration), 0);
  const elements: TimelineElement[] = [...fresh]
    .sort((a, b) => a.start_time - b.start_time)
    .map((clip) => {
      const element: TimelineElement = {
        id: `shot-${clip.timeline_item_id}`,
        assetId: clip.asset_id,
        assetUrl: clip.url,
        assetName: clip.label,
        assetType: 'video',
        sourceDuration: clip.duration,
        startTime: end,
        duration: clip.duration,
        trimStart: 0,
        trimEnd: 0,
        volume: 100,
        speed: 1,
        fadeIn: 0,
        fadeOut: 0,
        opacity: 100,
        locked: false,
      };
      end += clip.duration;
      return element;
    });

  const tracks = state.tracks.map((t, index) => (index === trackIndex ? { ...t, elements: [...t.elements, ...elements] } : t));
  // Same rule as the editor: at least 60s, and 10s of room after the last clip, in steps of 10s.
  const lastEnd = tracks.flatMap((t) => t.elements).reduce((max, el) => Math.max(max, el.startTime + el.duration), 0);
  const totalDuration = Math.max(state.totalDuration, 60, Math.ceil((lastEnd + 10) / 10) * 10);
  return {
    state: {
      ...state,
      tracks,
      totalDuration,
      importedTimelineItemIds: [...imported, ...fresh.map((clip) => clip.timeline_item_id)],
    },
    added: fresh.length,
  };
}
