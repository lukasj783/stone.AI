/**
 * Starting setups for the kinds of video the studio makes, one for each Studio video type. The
 * timeline itself is the same for all of them; a preset only loads a track layout and sets its
 * switches: the grid (beats or timecode) and frame rate, ripple editing, which tracks start
 * locked, the preview's shape, a runtime limit and starting markers.
 *
 * - Feature and short film: scenes run left to right on the main track on timecode, ripple on,
 *   with B-roll above and dialogue, effects, ambience and score below.
 * - Music video: a locked song track anchors everything; performance takes stack on video
 *   tracks and are cut on the beat grid, ripple off.
 * - Documentary: interviews with their sound, B-roll and archive above, narration and music
 *   (lowered under speech), lower-third titles.
 * - Ad: a fixed runtime; the voiceover leads, music is lowered under it, and text, logo and
 *   call-to-action overlays stack on top, with Hook and CTA markers.
 * - Explainer and educational: voiceover- or narration-led, with graphics, slides and text over
 *   footage or screen recordings; lessons are split into chapters.
 */

import type {
  TimelineAspectRatio,
  TimelineFormat,
  TimelineGridMode,
  TimelineMarkerKind,
  TimelineState,
  TimelineTrack,
  TimelineTrackType,
  TrackRole,
} from '../types/layers.types';
import { addMarker, makeTrack, withDuration } from './timeline-edit.ts'; // extension so `node --test` can load it

interface TrackPlan {
  type: TimelineTrackType;
  label: string;
  role: TrackRole;
  /** Starts locked, as a music video's song does, so a stray drag cannot break the sync. */
  locked?: boolean;
}

export type FormatId = Exclude<TimelineFormat, 'custom'>;

export interface FormatPreset {
  id: FormatId;
  label: string;
  description: string;
  aspectRatio: TimelineAspectRatio;
  gridMode: TimelineGridMode;
  fps: number;
  ripple: boolean;
  /** The marker kind the Add marker button offers first. */
  markerKind: TimelineMarkerKind;
  /** Top to bottom; upper picture tracks draw on top. */
  tracks: TrackPlan[];
  /** Runtimes offered, in seconds; the first is the default. None for open-ended formats. */
  runtimes?: number[];
}

/** The tracks a film's scenes need; shared by feature and short films. */
const FILM_TRACKS: TrackPlan[] = [
  { type: 'text', label: 'Subtitles', role: 'captions' },
  { type: 'video', label: 'B-roll', role: 'broll' },
  { type: 'video', label: 'Main', role: 'main' },
  { type: 'audio', label: 'Dialogue', role: 'dialogue' },
  { type: 'audio', label: 'Effects', role: 'sfx' },
  { type: 'audio', label: 'Ambience', role: 'sfx' },
  { type: 'audio', label: 'Score', role: 'music' },
];

export const FORMAT_PRESETS: readonly FormatPreset[] = [
  {
    id: 'feature-film',
    label: 'Feature film',
    description: 'Scenes left to right at 24 fps, ripple on, with dialogue, effects, ambience and score on their own tracks.',
    aspectRatio: '16:9',
    gridMode: 'timecode',
    fps: 24,
    ripple: true,
    markerKind: 'scene',
    tracks: FILM_TRACKS,
  },
  {
    id: 'short-film',
    label: 'Short film',
    description: 'Scenes left to right at 24 fps, ripple on, with dialogue, effects and score on their own tracks.',
    aspectRatio: '16:9',
    gridMode: 'timecode',
    fps: 24,
    ripple: true,
    markerKind: 'scene',
    tracks: FILM_TRACKS,
  },
  {
    id: 'music-video',
    label: 'Music video',
    description: 'A locked song, a beat grid, ripple off, and stacked performance takes cut on the beat.',
    aspectRatio: '16:9',
    gridMode: 'beats',
    fps: 30,
    ripple: false,
    markerKind: 'section',
    tracks: [
      { type: 'image', label: 'Overlays', role: 'overlay' },
      { type: 'video', label: 'B-roll', role: 'broll' },
      { type: 'video', label: 'Performance 2', role: 'performance' },
      { type: 'video', label: 'Performance 1', role: 'performance' },
      { type: 'audio', label: 'Song', role: 'song', locked: true },
      { type: 'audio', label: 'Effects', role: 'sfx' },
    ],
  },
  {
    id: 'documentary',
    label: 'Documentary',
    description: 'Interviews with B-roll and archive over them, narration with music lowered under it, and lower-third titles.',
    aspectRatio: '16:9',
    gridMode: 'timecode',
    fps: 25,
    ripple: true,
    markerKind: 'scene',
    tracks: [
      { type: 'text', label: 'Lower thirds', role: 'captions' },
      { type: 'image', label: 'Archive', role: 'overlay' },
      { type: 'video', label: 'B-roll', role: 'broll' },
      { type: 'video', label: 'Interviews', role: 'main' },
      { type: 'audio', label: 'Interview sound', role: 'dialogue' },
      { type: 'audio', label: 'Narration', role: 'narration' },
      { type: 'audio', label: 'Music', role: 'music' },
    ],
  },
  {
    id: 'ad',
    label: 'Ad',
    description: 'A fixed runtime on timecode, ripple on, a voiceover with music lowered under it, and text and CTA overlays.',
    aspectRatio: '9:16',
    gridMode: 'timecode',
    fps: 30,
    ripple: true,
    markerKind: 'marker',
    runtimes: [30, 15, 60],
    tracks: [
      { type: 'text', label: 'Text & CTA', role: 'captions' },
      { type: 'image', label: 'Logo & graphics', role: 'overlay' },
      { type: 'video', label: 'Footage', role: 'main' },
      { type: 'audio', label: 'Voiceover', role: 'voiceover' },
      { type: 'audio', label: 'Music', role: 'music' },
      { type: 'audio', label: 'Effects', role: 'sfx' },
    ],
  },
  {
    id: 'explainer',
    label: 'Explainer',
    description: 'Voiceover-led, with text and graphics over footage, music lowered under the voice, and sections.',
    aspectRatio: '16:9',
    gridMode: 'timecode',
    fps: 30,
    ripple: true,
    markerKind: 'section',
    tracks: [
      { type: 'text', label: 'Text', role: 'captions' },
      { type: 'image', label: 'Graphics', role: 'overlay' },
      { type: 'video', label: 'Footage', role: 'main' },
      { type: 'audio', label: 'Voiceover', role: 'voiceover' },
      { type: 'audio', label: 'Music', role: 'music' },
      { type: 'audio', label: 'Effects', role: 'sfx' },
    ],
  },
  {
    id: 'educational',
    label: 'Educational',
    description: 'A narrated lesson in chapters: slides and screen recordings, captions and titles, music lowered under the narration.',
    aspectRatio: '16:9',
    gridMode: 'timecode',
    fps: 30,
    ripple: true,
    markerKind: 'chapter',
    tracks: [
      { type: 'text', label: 'Captions', role: 'captions' },
      { type: 'text', label: 'Titles', role: 'overlay' },
      { type: 'image', label: 'Slides', role: 'overlay' },
      { type: 'video', label: 'Screen & footage', role: 'main' },
      { type: 'audio', label: 'Narration', role: 'narration' },
      { type: 'audio', label: 'Music', role: 'music' },
    ],
  },
];

export function formatPreset(id: TimelineFormat | undefined): FormatPreset | undefined {
  return FORMAT_PRESETS.find((preset) => preset.id === id);
}

/** The timeline preset for a Studio project's video type (feature_film, explainer…), when there is one. */
export function formatForVideoType(videoType: string | null | undefined): FormatId | undefined {
  const id = videoType === 'advertisement' ? 'ad' : videoType?.replace(/_/g, '-');
  return formatPreset(id as TimelineFormat)?.id;
}

/**
 * The state set up for a format: its preview shape, grid, frame rate, ripple, runtime and
 * tracks. No clip is lost: each planned track takes over an existing track with clips, first one
 * of the same role (so the Shot List's shots stay on Main), then one of the same type; tracks
 * with clips that no planned track takes stay at the bottom. Empty tracks not in the plan go.
 * The song track starts locked in a music video. An ad gets Hook and CTA markers unless it has them.
 */
export function applyFormat(state: TimelineState, id: FormatId, runtime?: number): TimelineState {
  const preset = formatPreset(id);
  if (!preset) return state;

  const withClips = state.tracks.filter((track) => track.elements.length > 0);
  const taken = new Set<string>();
  const assigned = new Map<number, TimelineTrack>();
  // By type, picture tracks fill from the base layer (V1) up and audio tracks from A1 down, so a
  // timeline's one video track becomes Main, not the B-roll above it.
  const indexes = preset.tracks.map((_, index) => index);
  const byType = [
    ...indexes.filter((i) => preset.tracks[i].type === 'audio'),
    ...indexes.filter((i) => preset.tracks[i].type !== 'audio').reverse(),
  ];
  for (const pass of ['role', 'type'] as const) {
    (pass === 'role' ? indexes : byType).forEach((index) => {
      const plan = preset.tracks[index];
      if (assigned.has(index)) return;
      const existing = withClips.find(
        (track) => !taken.has(track.id) && track.type === plan.type && (pass === 'type' || track.role === plan.role),
      );
      if (existing) {
        taken.add(existing.id);
        assigned.set(index, existing);
      }
    });
  }
  const tracks: TimelineTrack[] = [];
  preset.tracks.forEach((plan, index) => {
    const existing = assigned.get(index);
    tracks.push(
      existing
        ? { ...existing, label: plan.label, role: plan.role, locked: plan.locked ?? existing.locked }
        : makeTrack(tracks, plan.type, { label: plan.label, role: plan.role, locked: plan.locked }),
    );
  });
  tracks.push(...withClips.filter((track) => !taken.has(track.id)));

  const runtimeLimit = preset.runtimes ? (runtime && preset.runtimes.includes(runtime) ? runtime : preset.runtimes[0]) : null;
  let next: TimelineState = {
    ...state,
    format: id,
    aspectRatio: preset.aspectRatio,
    gridMode: preset.gridMode,
    fps: preset.fps,
    ripple: preset.ripple,
    tracks,
    runtimeLimit,
    selectedTrackId: null,
  };

  if (id === 'ad' && runtimeLimit) {
    const markers = next.markers ?? [];
    if (!markers.some((m) => m.kind === 'hook')) next = addMarker(next, 0, 'hook', 'Hook');
    if (!markers.some((m) => m.kind === 'cta')) next = addMarker(next, Math.max(0, runtimeLimit - 3), 'cta', 'CTA');
  }
  return withDuration(next);
}
