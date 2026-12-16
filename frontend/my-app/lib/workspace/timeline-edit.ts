/**
 * Edits to the studio timeline, as pure functions of its state.
 *
 * One model serves every kind of video: tracks of clips and a list of markers, on absolute time
 * in seconds. What differs between a music video, a film and an ad is set by switches on the
 * state, not by different code:
 * - `ripple`: trimming, deleting or duplicating a clip pulls or pushes the clips after it on its
 *   track; with ripple off nothing else moves, and a dropped clip overwrites what it lands on.
 * - locks: a locked track's or clip's existing clips cannot be moved, cut, trimmed or removed
 *   (a music video's song keeps the picture in sync); new clips can still be added to it.
 * - links: clips sharing a `linkId` (a dialogue clip's picture and its sound) move, cut, trim
 *   and delete together.
 */

import type {
  TimelineElement,
  TimelineMarker,
  TimelineMarkerKind,
  TimelineState,
  TimelineTrack,
  TimelineTrackType,
  TrackRole,
} from '../types/layers.types';

/** Shortest a clip can be, in seconds. */
export const MIN_CLIP = 0.1;
const EPSILON = 1e-6;

let idCount = 0;
/** A fresh id; unique within the page. */
export function newId(prefix: string): string {
  idCount += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCount}-${Math.random().toString(36).slice(2, 7)}`;
}

const endOf = (el: TimelineElement) => el.startTime + el.duration;
const speedOf = (el: TimelineElement) => (el.speed > 0 ? el.speed : 1);

// ─── Tracks ──────────────────────────────────────────────────────────────────

/** Whether a track takes a clip of this asset type: audio on audio tracks, text on text tracks, pictures on the rest. */
export function acceptsAsset(track: Pick<TimelineTrack, 'type'>, assetType: TimelineElement['assetType']): boolean {
  if (assetType === 'audio') return track.type === 'audio';
  if (assetType === 'text') return track.type === 'text' || track.type === 'caption';
  return track.type === 'video' || track.type === 'image';
}

/**
 * The track a new clip of this asset type goes on: the first that takes it with one of the
 * preferred roles (a song on the Song track, even when locked), else the first unlocked one that
 * takes it, else any that takes it. Null when none does.
 */
export function trackForAsset(
  state: TimelineState,
  assetType: TimelineElement['assetType'],
  preferredRoles: readonly TrackRole[] = [],
): TimelineTrack | null {
  const taking = state.tracks.filter((track) => acceptsAsset(track, assetType));
  return (
    taking.find((track) => track.role && preferredRoles.includes(track.role)) ??
    taking.find((track) => !track.locked) ??
    taking[0] ??
    null
  );
}

/** Where the last clip on any track ends, in seconds; 0 when the timeline is empty. */
export function contentEnd(tracks: readonly TimelineTrack[]): number {
  let end = 0;
  for (const track of tracks) {
    for (const element of track.elements) end = Math.max(end, endOf(element));
  }
  return end;
}

/**
 * The timeline's length: at least 60 s, and at least 10 s past the last clip, marker and
 * runtime limit, in steps of 10 s.
 */
export function withDuration(state: TimelineState): TimelineState {
  const markerEnd = (state.markers ?? []).reduce((max, marker) => Math.max(max, marker.time), 0);
  const last = Math.max(contentEnd(state.tracks), markerEnd, state.runtimeLimit ?? 0);
  return { ...state, totalDuration: Math.max(60, Math.ceil((last + 10) / 10) * 10) };
}

const TYPE_NAMES: Record<TimelineTrackType, string> = {
  video: 'Video',
  audio: 'Audio',
  text: 'Text',
  image: 'Image',
  caption: 'Captions',
};

/** A new empty track; its label numbers it after the tracks of its type, "Video 2". */
export function makeTrack(
  existing: readonly TimelineTrack[],
  type: TimelineTrackType,
  options: { label?: string; role?: TrackRole; locked?: boolean } = {},
): TimelineTrack {
  const sameType = existing.filter((track) => track.type === type).length;
  return {
    id: newId(`track-${type}`),
    type,
    label: options.label ?? (sameType === 0 ? TYPE_NAMES[type] : `${TYPE_NAMES[type]} ${sameType + 1}`),
    role: options.role,
    elements: [],
    muted: false,
    solo: false,
    locked: options.locked ?? false,
    collapsed: false,
  };
}

/**
 * The state with a new track of `type`. Picture and text tracks go above the others of their
 * kind (they draw on top); audio tracks go below the last audio track.
 */
export function addTrack(state: TimelineState, type: TimelineTrackType): TimelineState {
  const track = makeTrack(state.tracks, type);
  const tracks = [...state.tracks];
  if (type === 'audio') {
    const lastAudio = tracks.map((t) => t.type).lastIndexOf('audio');
    tracks.splice(lastAudio >= 0 ? lastAudio + 1 : tracks.length, 0, track);
  } else {
    const firstVisual = tracks.findIndex((t) => t.type !== 'audio');
    tracks.splice(firstVisual >= 0 ? firstVisual : 0, 0, track);
  }
  return { ...state, tracks, selectedTrackId: track.id };
}

/** The state without the track, when it is empty; unchanged otherwise. */
export function removeTrack(state: TimelineState, trackId: string): TimelineState {
  const track = state.tracks.find((t) => t.id === trackId);
  if (!track || track.elements.length > 0) return state;
  return {
    ...state,
    tracks: state.tracks.filter((t) => t.id !== trackId),
    selectedTrackId: state.selectedTrackId === trackId ? null : state.selectedTrackId,
  };
}

/** The state with the track's mute (hide, for picture tracks), solo or lock switched. */
export function toggleTrackFlag(state: TimelineState, trackId: string, flag: 'muted' | 'solo' | 'locked'): TimelineState {
  return { ...state, tracks: state.tracks.map((t) => (t.id === trackId ? { ...t, [flag]: !t[flag] } : t)) };
}

/**
 * Short names for the tracks, by id: picture tracks V1, V2… and text tracks T1, T2… counted
 * from the bottom (V1 is the base layer), audio tracks A1, A2… from the top.
 */
export function trackCodes(tracks: readonly TimelineTrack[]): Record<string, string> {
  const codes: Record<string, string> = {};
  let video = 0;
  let text = 0;
  for (let i = tracks.length - 1; i >= 0; i--) {
    const track = tracks[i];
    if (track.type === 'video' || track.type === 'image') codes[track.id] = `V${++video}`;
    else if (track.type === 'text' || track.type === 'caption') codes[track.id] = `T${++text}`;
  }
  let audio = 0;
  for (const track of tracks) if (track.type === 'audio') codes[track.id] = `A${++audio}`;
  return codes;
}

// ─── Clips: lookups ──────────────────────────────────────────────────────────

/** The track holding the clip, or undefined. */
export function trackOf(state: TimelineState, elementId: string): TimelineTrack | undefined {
  return state.tracks.find((track) => track.elements.some((el) => el.id === elementId));
}

export function findElement(state: TimelineState, elementId: string): TimelineElement | undefined {
  return trackOf(state, elementId)?.elements.find((el) => el.id === elementId);
}

/** Whether a clip cannot be changed: it or its track is locked. */
export function isFrozen(state: TimelineState, elementId: string): boolean {
  const track = trackOf(state, elementId);
  const el = track?.elements.find((e) => e.id === elementId);
  return !track || !el || track.locked || el.locked;
}

/** The clip and those linked to it, as ids; just the clip when it has no links. */
export function linkedIds(state: TimelineState, elementId: string): string[] {
  const el = findElement(state, elementId);
  if (!el) return [];
  if (!el.linkId) return [elementId];
  return state.tracks.flatMap((t) => t.elements.filter((e) => e.linkId === el.linkId).map((e) => e.id));
}

/** The clip's group (itself and its links), or just itself when `alone`; empty when any is frozen. */
function editableGroup(state: TimelineState, elementId: string, alone = false): string[] {
  const ids = alone ? [elementId] : linkedIds(state, elementId);
  return ids.length > 0 && ids.every((id) => !isFrozen(state, id)) ? ids : [];
}

/** The state with every track's clips run through `map`, which may return several clips or none. */
function mapClips(state: TimelineState, map: (el: TimelineElement, track: TimelineTrack) => TimelineElement[]): TimelineState {
  return {
    ...state,
    tracks: state.tracks.map((track) => ({ ...track, elements: track.elements.flatMap((el) => map(el, track)) })),
  };
}

/** The track with the clips that start at or after `from` (other than `except`) moved by `delta`. */
function rippleTrack(track: TimelineTrack, from: number, delta: number, except: ReadonlySet<string>): TimelineTrack {
  if (Math.abs(delta) < EPSILON) return track;
  return {
    ...track,
    elements: track.elements.map((el) =>
      !except.has(el.id) && el.startTime >= from - EPSILON ? { ...el, startTime: Math.max(0, el.startTime + delta) } : el,
    ),
  };
}

// ─── Clips: edits ────────────────────────────────────────────────────────────

/**
 * The state with the clip, and the clips linked to it, cut at `time`. The second parts go on
 * from where the first stopped in the source, and are linked to each other. Unchanged when
 * `time` is not inside the clip or any of the group is locked.
 */
export function splitElementAt(state: TimelineState, elementId: string, time: number): TimelineState {
  const group = new Set(editableGroup(state, elementId));
  const target = findElement(state, elementId);
  if (!target || group.size === 0 || time - target.startTime < MIN_CLIP || endOf(target) - time < MIN_CLIP) return state;
  const secondLink = target.linkId ? newId('link') : undefined;
  let selected: string | null = null;
  const next = mapClips(state, (el) => {
    if (!group.has(el.id)) return [el];
    const offset = time - el.startTime;
    if (offset < MIN_CLIP || el.duration - offset < MIN_CLIP) return [el];
    const second = {
      ...el,
      id: newId('clip'),
      startTime: time,
      duration: el.duration - offset,
      trimStart: el.trimStart + offset * speedOf(el),
      fadeIn: 0,
      linkId: secondLink,
    };
    if (el.id === elementId) selected = second.id;
    return [{ ...el, duration: offset, fadeOut: 0 }, second];
  });
  return selected ? { ...next, selectedElementId: selected } : state;
}

/**
 * The state with a copy of the clip (and its links, linked to each other) placed right after
 * it, and selected. With ripple on, the clips after it on its track make room; with ripple off,
 * the copy overwrites what it lands on.
 */
export function duplicateElement(state: TimelineState, elementId: string): TimelineState {
  const group = new Set(editableGroup(state, elementId));
  if (group.size === 0) return state;
  const copyLink = findElement(state, elementId)?.linkId ? newId('link') : undefined;
  let selected: string | null = null;
  let next: TimelineState = { ...state, tracks: state.tracks.map((track) => {
    const originals = track.elements.filter((el) => group.has(el.id));
    if (originals.length === 0) return track;
    let result = track;
    for (const el of originals) {
      const copy = { ...el, id: newId('clip'), startTime: endOf(el), linkId: copyLink };
      if (el.id === elementId) selected = copy.id;
      // Ripple on: the clips after it make room. Off: the copy overwrites what it lands on.
      if (state.ripple) result = rippleTrack(result, endOf(el), el.duration, group);
      else result = overwriteRange(result, copy.startTime, endOf(copy), group);
      result = { ...result, elements: [...result.elements, copy] };
    }
    return result;
  }) };
  next = { ...next, selectedElementId: selected };
  return next;
}

/**
 * The state without the clip and its links. With ripple on, the clips after each on its track
 * close the gap. Unchanged when any of them is locked.
 */
export function removeElement(state: TimelineState, elementId: string): TimelineState {
  const group = new Set(editableGroup(state, elementId));
  if (group.size === 0) return state;
  const tracks = state.tracks.map((track) => {
    const removed = track.elements.filter((el) => group.has(el.id));
    if (removed.length === 0) return track;
    let result: TimelineTrack = { ...track, elements: track.elements.filter((el) => !group.has(el.id)) };
    if (state.ripple) {
      // Latest first, so each gap closes from where it was.
      for (const el of [...removed].sort((a, b) => b.startTime - a.startTime)) result = rippleTrack(result, endOf(el), -el.duration, group);
    }
    return result;
  });
  return {
    ...state,
    tracks,
    selectedElementId: state.selectedElementId && group.has(state.selectedElementId) ? null : state.selectedElementId,
  };
}

/**
 * The track with the stretch from `start` to `end` cleared for a clip being dropped there:
 * clips fully under it go, clips sticking out on one side are trimmed, and a clip it lands in
 * the middle of is cut around it. Clips in `except` are left alone.
 */
export function overwriteRange(track: TimelineTrack, start: number, end: number, except: ReadonlySet<string>): TimelineTrack {
  if (end - start < EPSILON) return track;
  const elements = track.elements.flatMap((el) => {
    const elEnd = endOf(el);
    if (except.has(el.id) || elEnd <= start + EPSILON || el.startTime >= end - EPSILON) return [el];
    const keepBefore = start - el.startTime;
    const keepAfter = elEnd - end;
    const parts: TimelineElement[] = [];
    if (keepBefore >= MIN_CLIP) parts.push({ ...el, duration: keepBefore, fadeOut: 0 });
    if (keepAfter >= MIN_CLIP) {
      const cut = end - el.startTime;
      parts.push({
        ...el,
        id: parts.length > 0 ? newId('clip') : el.id,
        // Only one part keeps the clip's links.
        linkId: parts.length > 0 ? undefined : el.linkId,
        startTime: end,
        duration: keepAfter,
        trimStart: el.trimStart + cut * speedOf(el),
        fadeIn: 0,
      });
    }
    return parts;
  });
  return { ...track, elements };
}

/**
 * The clip's group moved so the clip starts at `startTime`, the others by the same amount, from
 * where they were in `base` (the state when the drag began, so moves do not drift). The group
 * is held back from going before 0. With `toTrackId`, the clip (not its links) also goes to that
 * track when it takes it and is not locked. With `drop`, and ripple off, each moved clip
 * overwrites what it lands on.
 */
export function moveClip(
  base: TimelineState,
  elementId: string,
  startTime: number,
  { toTrackId, drop = false }: { toTrackId?: string; drop?: boolean } = {},
): TimelineState {
  const ids = editableGroup(base, elementId);
  const clip = findElement(base, elementId);
  if (!clip || ids.length === 0) return base;
  const group = new Set(ids);
  const earliest = Math.min(...base.tracks.flatMap((t) => t.elements.filter((e) => group.has(e.id)).map((e) => e.startTime)));
  const delta = Math.max(startTime - clip.startTime, -earliest);

  let next = mapClips(base, (el) => (group.has(el.id) ? [{ ...el, startTime: el.startTime + delta }] : [el]));

  const from = trackOf(next, elementId);
  const to = toTrackId ? next.tracks.find((t) => t.id === toTrackId) : undefined;
  if (from && to && to.id !== from.id && !to.locked && acceptsAsset(to, clip.assetType)) {
    const moved = from.elements.find((el) => el.id === elementId)!;
    next = {
      ...next,
      tracks: next.tracks.map((t) => {
        if (t.id === from.id) return { ...t, elements: t.elements.filter((el) => el.id !== elementId) };
        if (t.id === to.id) return { ...t, elements: [...t.elements, moved] };
        return t;
      }),
      selectedTrackId: to.id,
    };
  }

  if (drop && !base.ripple) {
    next = {
      ...next,
      tracks: next.tracks.map((track) => {
        let result = track;
        for (const el of track.elements.filter((e) => group.has(e.id))) result = overwriteRange(result, el.startTime, endOf(el), group);
        return result;
      }),
    };
  }
  return next;
}

/**
 * The clip's edge moved by `delta` seconds from where it was in `base`, and its links' edges
 * with it unless `alone` (for J/L cuts, where a picture and its sound are cut at different times).
 *
 * The start edge with ripple off moves the clip's start and its in-point in the source together;
 * with ripple on the clip keeps its place and the clips after it close up or make room. The end
 * edge changes the length; with ripple on the clips after it follow. A clip never runs past its
 * source's ends or below the shortest length.
 */
export function trimClip(
  base: TimelineState,
  elementId: string,
  edge: 'start' | 'end',
  delta: number,
  { alone = false }: { alone?: boolean } = {},
): TimelineState {
  const group = new Set(editableGroup(base, elementId, alone));
  if (group.size === 0) return base;
  const ripple = !!base.ripple;

  const tracks = base.tracks.map((track) => {
    let result = track;
    for (const el of track.elements.filter((e) => group.has(e.id))) {
      const speed = speedOf(el);
      const sourceLeft = el.sourceDuration ? (el.sourceDuration - el.trimStart) / speed : Infinity;
      let trimmed: TimelineElement;
      let shift = 0;
      if (edge === 'end') {
        const duration = Math.max(MIN_CLIP, Math.min(el.duration + delta, sourceLeft));
        trimmed = { ...el, duration };
        shift = duration - el.duration;
      } else {
        // Not before the source's start (nor the timeline's, without ripple), not past the clip's end.
        let d = Math.max(delta, -el.trimStart / speed);
        if (!ripple) d = Math.max(d, -el.startTime);
        d = Math.min(d, el.duration - MIN_CLIP);
        trimmed = ripple
          ? { ...el, duration: el.duration - d, trimStart: el.trimStart + d * speed }
          : { ...el, startTime: el.startTime + d, duration: el.duration - d, trimStart: el.trimStart + d * speed };
        shift = -d;
      }
      result = { ...result, elements: result.elements.map((e) => (e.id === el.id ? trimmed : e)) };
      if (ripple) result = rippleTrack(result, endOf(el), shift, group);
    }
    return result;
  });
  return { ...base, tracks };
}

/**
 * The state with the video clip's sound put on an audio track as its own clip, linked to the
 * picture, which goes silent. The sound goes on the first dialogue or voiceover track, else the
 * first unlocked audio track, else a new Dialogue track. Unchanged for clips already linked,
 * that are not video, or that are locked.
 */
export function detachAudio(state: TimelineState, elementId: string): TimelineState {
  const clip = findElement(state, elementId);
  if (!clip || clip.assetType !== 'video' || clip.linkId || isFrozen(state, elementId)) return state;
  let next = state;
  let audioTrack =
    next.tracks.find((t) => t.type === 'audio' && !t.locked && (t.role === 'dialogue' || t.role === 'narration' || t.role === 'voiceover')) ??
    next.tracks.find((t) => t.type === 'audio' && !t.locked);
  if (!audioTrack) {
    audioTrack = makeTrack(next.tracks, 'audio', { label: 'Dialogue', role: 'dialogue' });
    next = { ...next, tracks: [...next.tracks, audioTrack] };
  }
  const linkId = newId('link');
  const sound: TimelineElement = { ...clip, id: newId('clip'), assetType: 'audio', opacity: 100, linkId };
  const soundTrackId = audioTrack.id;
  return {
    ...next,
    tracks: next.tracks.map((t) => {
      if (t.id === soundTrackId) return { ...t, elements: [...t.elements, sound] };
      return { ...t, elements: t.elements.map((el) => (el.id === elementId ? { ...el, volume: 0, linkId } : el)) };
    }),
  };
}

/** The state with the clip's group no longer linked, so each part moves on its own. */
export function unlinkElement(state: TimelineState, elementId: string): TimelineState {
  const linkId = findElement(state, elementId)?.linkId;
  if (!linkId) return state;
  return mapClips(state, (el) => [el.linkId === linkId ? { ...el, linkId: undefined } : el]);
}

// ─── Markers ─────────────────────────────────────────────────────────────────

export const MARKER_NAMES: Record<TimelineMarkerKind, string> = {
  marker: 'Marker',
  beat: 'Beat',
  section: 'Section',
  scene: 'Scene',
  chapter: 'Chapter',
  hook: 'Hook',
  cta: 'CTA',
};

/** The state with a marker at `time`, kept in time order. */
export function addMarker(state: TimelineState, time: number, kind: TimelineMarkerKind = 'marker', label?: string): TimelineState {
  const markers = state.markers ?? [];
  const count = markers.filter((m) => m.kind === kind).length;
  const marker: TimelineMarker = {
    id: newId('marker'),
    time: Math.max(0, time),
    label: label ?? `${MARKER_NAMES[kind]} ${count + 1}`,
    kind,
  };
  return { ...state, markers: [...markers, marker].sort((a, b) => a.time - b.time) };
}

export function updateMarker(state: TimelineState, markerId: string, changes: Partial<Omit<TimelineMarker, 'id'>>): TimelineState {
  const markers = (state.markers ?? []).map((m) => (m.id === markerId ? { ...m, ...changes, time: Math.max(0, changes.time ?? m.time) } : m));
  return { ...state, markers: markers.sort((a, b) => a.time - b.time) };
}

export function removeMarker(state: TimelineState, markerId: string): TimelineState {
  return { ...state, markers: (state.markers ?? []).filter((m) => m.id !== markerId) };
}

// ─── Undo ────────────────────────────────────────────────────────────────────

/** What undo and redo bring back: the edit, not the playhead, zoom or tool. */
export type TimelineEdit = Pick<
  TimelineState,
  | 'tracks' | 'markers' | 'bpm' | 'beatOffset' | 'aspectRatio' | 'format' | 'runtimeLimit'
  | 'gridMode' | 'fps' | 'ripple' | 'selectedElementId' | 'selectedTrackId'
>;

export function editOf(state: TimelineState): TimelineEdit {
  const {
    tracks, markers, bpm, beatOffset, aspectRatio, format, runtimeLimit, gridMode, fps, ripple, selectedElementId, selectedTrackId,
  } = state;
  return { tracks, markers, bpm, beatOffset, aspectRatio, format, runtimeLimit, gridMode, fps, ripple, selectedElementId, selectedTrackId };
}

/** The state with an edit put back, keeping the playhead, zoom and tool. */
export function restoreEdit(state: TimelineState, edit: TimelineEdit): TimelineState {
  return withDuration({ ...state, ...edit });
}
