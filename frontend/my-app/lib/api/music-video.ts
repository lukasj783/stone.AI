/** A music video's analysed song, its references, its shot plan and its clips (backend: /api/music-video). */

import type { RenderMethod, RenderPrices, ShotVideoStatus, VideoResolution } from '../workspace/shot-videos';
import type { PlannedCharacter, PlannedEntity, PlannedShot, ShotType } from '../workspace/shot-plan';
import type { LyricLine, SongSection } from '../workspace/song-map';
import { readApiError } from './errors';

function getApiBaseUrl(): string {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
  return baseUrl.replace(/\/$/, '');
}

async function request<T>(path: string, init: RequestInit | undefined, fallbackMessage: string): Promise<T> {
  const response = await fetch(`${getApiBaseUrl()}/api/music-video/${path}`, init);
  if (!response.ok) return readApiError(response, fallbackMessage);
  return response.status === 204 ? (undefined as T) : (await response.json() as T);
}

const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

export type SongStep = 'vocals' | 'structure' | 'lyrics' | 'director';

export interface SectionDirection {
  section_id: string;
  mood: string;
  meaning: string;
  /** What we see while this section plays. */
  idea: string;
  shot_type: ShotType;
}

/** The music director's proposal for the video. */
export interface Direction {
  summary: string;
  genre: string;
  mood: string;
  themes: string[];
  story: string;
  look: string;
  sections: SectionDirection[];
}

export interface SongStepState {
  status: 'waiting' | 'running' | 'done' | 'failed';
  message: string | null;
}

export interface Song {
  project_id: string;
  /** Changes with every analysis; edits name it so they can't land on another song. */
  run_id: string;
  status: 'running' | 'ready' | 'failed';
  steps: Record<SongStep, SongStepState>;
  error_message: string | null;
  file_name: string;
  audio_url: string;
  vocals_url: string | null;
  duration: number;
  /** Language code, or null when it is detected from the singing. */
  language: string | null;
  bpm: number | null;
  /** Where the first bar starts, in seconds. */
  beat_offset: number;
  beats: number[];
  downbeats: number[];
  peaks: number[];
  energy: number[];
  sections: SongSection[];
  user_lyrics: string;
  lyric_lines: LyricLine[];
  /** Pasted lyrics can be timed without listening to the song again. */
  has_heard_words: boolean;
  /** `is_outdated`: the sections or lyrics changed after the director heard the song. */
  direction: (Direction & { is_outdated: boolean }) | null;
  /** What the user asked the director for. */
  director_note: string;
  confirmed_at: string | null;
}

export type ReferenceKind = 'character' | 'location' | 'object' | 'style' | 'motion';

export interface MusicVideoReference {
  id: string;
  kind: ReferenceKind;
  name: string;
  url: string;
}

export interface MusicVideoInputs {
  song: Song | null;
  references: MusicVideoReference[];
}

export interface SongEdits {
  sections?: Pick<SongSection, 'id' | 'label' | 'start'>[];
  lyric_lines?: LyricLine[];
  user_lyrics?: string;
  bpm?: number;
  beat_offset?: number;
  direction?: Direction;
  confirmed?: boolean;
}

export type Pacing = 'calm' | 'balanced' | 'fast';

export interface PlanContent {
  /** The video from beginning to end. */
  concept: string;
  /** Colour, light, camera and wardrobe shared by every shot. */
  look: string;
  characters: PlannedCharacter[];
  places: PlannedEntity[];
  objects: PlannedEntity[];
  shots: PlannedShot[];
}

export interface ShotPlan extends PlanContent {
  project_id: string;
  /** Changes every time the shots are planned; edits name it. */
  plan_id: string;
  status: 'running' | 'ready' | 'failed';
  error_message: string | null;
  pacing: Pacing;
  note: string;
  /** The sections or lyrics changed after the shots were planned. */
  is_outdated: boolean;
  /** When the plan last became scenes and shots, and whether it changed since. */
  applied_at: string | null;
  is_changed: boolean;
}

export interface AppliedPlan {
  /** False when nothing was changed yet because it needs a confirmation. */
  applied: boolean;
  plan: ShotPlan;
  scenes: number;
  shots: number;
  /** Scenes that don't come from the plan (a script's), and finished frames, that go. */
  scenes_removed: number;
  frames_removed: number;
  /** Whose reference picture couldn't be copied. */
  pictures_missing: string[];
}

export function getMusicVideoInputs(projectId: string): Promise<MusicVideoInputs> {
  return request(projectId, undefined, 'Could not load the song');
}

export function uploadSong(projectId: string, file: File, lyrics: string, language: string): Promise<Song> {
  const form = new FormData();
  form.append('file', file);
  form.append('lyrics', lyrics);
  form.append('language', language);
  return request(`${projectId}/song`, { method: 'POST', body: form }, 'Could not upload the song');
}

/** Without `steps`, only the steps that didn't finish run again (all of them when all did). */
export function analyseSong(projectId: string, options: { steps?: SongStep[]; language?: string; director_note?: string } = {}): Promise<Song> {
  return request(`${projectId}/song/analyse`, json('POST', options), 'Could not analyse the song');
}

export function saveSong(projectId: string, runId: string, edits: SongEdits): Promise<Song> {
  return request(`${projectId}/song`, json('PATCH', { run_id: runId, ...edits }), 'Could not save the song');
}

export function addReference(projectId: string, kind: ReferenceKind, file: File): Promise<MusicVideoReference> {
  const form = new FormData();
  form.append('kind', kind);
  form.append('file', file);
  return request(`${projectId}/references`, { method: 'POST', body: form }, `Could not upload ${file.name}`);
}

export function renameReference(projectId: string, id: string, name: string): Promise<MusicVideoReference> {
  return request(`${projectId}/references/${id}`, json('PATCH', { name }), 'Could not rename the reference');
}

export function removeReference(projectId: string, id: string): Promise<void> {
  return request(`${projectId}/references/${id}`, { method: 'DELETE' }, 'Could not remove the reference');
}

export async function getShotPlan(projectId: string): Promise<ShotPlan | null> {
  const { plan } = await request<{ plan: ShotPlan | null }>(`${projectId}/plan`, undefined, 'Could not load the shot plan');
  return plan;
}

/** Cuts the song into shots and plans each of them in the background. One paid request. */
export function planShots(projectId: string, pacing: Pacing, note: string): Promise<ShotPlan> {
  return request(`${projectId}/plan`, json('POST', { pacing, note }), 'Could not plan the shots');
}

export function saveShotPlan(projectId: string, planId: string, edits: Partial<PlanContent>): Promise<ShotPlan> {
  return request(`${projectId}/plan`, json('PATCH', { plan_id: planId, ...edits }), 'Could not save the shot plan');
}

/** Makes the cast, scenes and shots match the plan. `confirmed` agrees to removing what the answer counted. */
export function applyShotPlan(projectId: string, planId: string, confirmed: boolean): Promise<AppliedPlan> {
  return request(`${projectId}/plan/apply`, json('POST', { plan_id: planId, confirmed }), 'Could not create the scenes');
}

/** A planned shot with its storyboard frame and its clip. */
export interface ShotVideo {
  shot_id: string;
  scene_id: string;
  /** Counted through the whole song. */
  number: number;
  section: string;
  start: number;
  end: number;
  type: string;
  description: string;
  shot_size: string;
  characters: string[];
  /** Whole seconds to render; the clip is trimmed to the shot on the timeline. */
  seconds: number;
  method: RenderMethod;
  /** What the user picked instead of the automatic choice. */
  chosen_method: RenderMethod | null;
  dance_id: string | null;
  frame_url: string | null;
  video_url: string | null;
  status: ShotVideoStatus;
  /** Why it failed, or why its clip no longer fits. */
  message: string | null;
}

export interface ShotVideos {
  shots: ShotVideo[];
  /** US dollars per second. */
  prices: RenderPrices;
  song_url: string;
  /** False when the voice couldn't be separated: lip sync then listens to the whole song. */
  has_vocals: boolean;
  dances: { id: string; name: string; url: string }[];
}

export function getShotVideos(projectId: string): Promise<ShotVideos> {
  return request(`${projectId}/videos`, undefined, 'Could not load the video clips');
}

/** Paid: one WaveSpeed job per shot. Without `shotIds`, every shot that has a frame but no clip that fits. */
export function renderShots(projectId: string, resolution: VideoResolution, shotIds?: string[]): Promise<ShotVideos> {
  return request(`${projectId}/videos`, json('POST', { resolution, shot_ids: shotIds }), 'Could not render the shots');
}

/** Shots that are already being made still finish. */
export function stopRender(projectId: string): Promise<ShotVideos> {
  return request(`${projectId}/videos/stop`, { method: 'POST' }, 'Could not stop the render');
}

/** `method` null: whatever fits the shot's type. */
export function chooseRenderMethod(projectId: string, shotId: string, method: RenderMethod | null, danceId: string | null): Promise<ShotVideos> {
  return request(`${projectId}/videos/${shotId}`, json('PATCH', { method, dance_id: danceId }), 'Could not save the choice');
}
