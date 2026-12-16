/**
 * Bringing shot videos added from the Shot List onto the studio timeline.
 */

import type { TimelineElement, TimelineMarker, TimelineState } from '../types/layers.types';
import { newId } from './timeline-edit.ts'; // extension so `node --test` can load it

/** A shot video on the project timeline, as GET /api/video/shot-list/timeline returns it. */
export interface ShotClip {
  timeline_item_id: string;
  shot_id: string | null;
  asset_id: string;
  url: string;
  start_time: number;
  duration: number;
  label: string;
  /** A shot cut to a song: it belongs at `start_time`, and its file may be longer than `duration`. */
  in_song?: boolean;
  source_duration?: number | null;
}

/** The scene a shot belongs to, from its label ("Scene 2 · Shot 3"), or null. */
export function sceneOf(label: string): number | null {
  const match = /scene\s+(\d+)/i.exec(label);
  return match ? Number(match[1]) : null;
}

/**
 * The track shots go on: the main (or performance) track nearest the base layer, else the
 * bottom video track (V1), so they do not land on a B-roll track above it. -1 when there is none.
 */
export function shotTrackIndex(state: TimelineState): number {
  const video = state.tracks.map((track, index) => ({ track, index })).filter(({ track }) => track.type === 'video');
  const main = video.filter(({ track }) => track.role === 'main' || track.role === 'performance');
  return (main.at(-1) ?? video.at(-1))?.index ?? -1;
}

/**
 * `state` with every clip it has not taken in before added to the end of its main video track,
 * in timeline order (a shot cut to a song goes to its own time, when that is free), and a Scene marker where each new scene starts (unless one by that name is
 * there). Each clip is taken in once: one deleted from the timeline stays deleted. `added` is how
 * many were added; with none, `state` comes back unchanged.
 */
export function mergeShotClips(state: TimelineState, clips: readonly ShotClip[]): { state: TimelineState; added: number } {
  const imported = new Set(state.importedTimelineItemIds ?? []);
  const fresh = clips.filter((clip) => !imported.has(clip.timeline_item_id));
  const trackIndex = shotTrackIndex(state);
  if (fresh.length === 0 || trackIndex < 0) return { state, added: 0 };

  const track = state.tracks[trackIndex];
  let end = track.elements.reduce((max, el) => Math.max(max, el.startTime + el.duration), 0);
  const taken = track.elements.map((el) => ({ start: el.startTime, end: el.startTime + el.duration }));
  const isFree = (start: number, stop: number) => taken.every((span) => stop <= span.start + 0.001 || start >= span.end - 0.001);
  const elements: TimelineElement[] = [...fresh]
    .sort((a, b) => a.start_time - b.start_time)
    .map((clip) => {
      const startTime = clip.in_song && isFree(clip.start_time, clip.start_time + clip.duration) ? clip.start_time : end;
      const element: TimelineElement = {
        id: `shot-${clip.timeline_item_id}`,
        assetId: clip.asset_id,
        assetUrl: clip.url,
        assetName: clip.label,
        assetType: 'video',
        sourceDuration: clip.source_duration ?? clip.duration,
        startTime,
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
      end = Math.max(end, startTime + clip.duration);
      taken.push({ start: startTime, end: startTime + clip.duration });
      return element;
    });

  const tracks = state.tracks.map((t, index) => (index === trackIndex ? { ...t, elements: [...t.elements, ...elements] } : t));

  // A Scene marker where each scene's first new shot starts.
  const markers: TimelineMarker[] = [...(state.markers ?? [])];
  for (const element of elements) {
    const scene = sceneOf(element.assetName);
    if (scene === null) continue;
    const label = `Scene ${scene}`;
    if (markers.some((marker) => marker.label === label)) continue;
    markers.push({ id: newId('marker'), time: element.startTime, label, kind: 'scene' });
  }
  markers.sort((a, b) => a.time - b.time);
  // Same rule as the editor: at least 60s, and 10s of room after the last clip, in steps of 10s.
  const lastEnd = Math.max(
    tracks.flatMap((t) => t.elements).reduce((max, el) => Math.max(max, el.startTime + el.duration), 0),
    markers.reduce((max, marker) => Math.max(max, marker.time), 0),
  );
  const totalDuration = Math.max(state.totalDuration, 60, Math.ceil((lastEnd + 10) / 10) * 10);
  return {
    state: {
      ...state,
      tracks,
      markers,
      totalDuration,
      importedTimelineItemIds: [...imported, ...fresh.map((clip) => clip.timeline_item_id)],
    },
    added: fresh.length,
  };
}
