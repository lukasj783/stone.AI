import { readApiError } from './errors';

/** What "Generate speech for all scenes at once" on the Voices page would do now, shown before it starts. */
export interface SpeechBatchPreflight {
  project_id: string;
  total_lines: number;
  lines_to_voice: number;
  /** Lines whose clip already matches their text and voice: not spoken again. */
  lines_skipped: number;
  scenes_to_voice: number;
  estimated_characters: number;
  missing_voices: string[];
  /** Null when the API key can't read the ElevenLabs subscription. */
  quota_remaining: number | null;
  /** Characters needed beyond what is left this period (0 = enough). */
  quota_shortfall: number;
  /** Lines spoken at the same time (ELEVENLABS_MAX_CONCURRENCY). */
  concurrency: number;
}

export interface SpeechBatchScene {
  scene_id: string;
  total_lines: number;
  completed_lines: number;
  failed_lines: number;
}

export interface SpeechBatchFailure {
  scene_id: string;
  block_id: string;
  message: string;
}

export interface SpeechBatch {
  batch_id: string;
  project_id: string;
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';
  model: string | null;
  error_message: string | null;
  total_lines: number;
  completed_lines: number;
  failed_lines: number;
  cancelled_lines: number;
  characters_used: number;
  estimated_characters: number;
  /** "celery" (Redis workers) or "local" (worker threads inside the backend, the fallback). */
  runner: 'celery' | 'local';
  created_at: string | null;
  completed_at: string | null;
  scenes: SpeechBatchScene[];
  failures: SpeechBatchFailure[];
}

export const isSpeechBatchActive = (batch: SpeechBatch | null): boolean =>
  Boolean(batch && (batch.status === 'queued' || batch.status === 'running'));

function batchesUrl(path = ''): string {
  const baseUrl = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '');
  return `${baseUrl}/api/story/audio/batches${path}`;
}

async function postJson<T>(url: string, body: unknown, fallback: string): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) return readApiError(response, fallback);
  return response.json() as Promise<T>;
}

export async function getSpeechBatchPreflight(projectId: string): Promise<SpeechBatchPreflight> {
  const response = await fetch(batchesUrl(`/preflight?project_id=${encodeURIComponent(projectId)}`));
  if (!response.ok) return readApiError(response, 'Failed to check the lines');
  return response.json() as Promise<SpeechBatchPreflight>;
}

export function startSpeechBatch(projectId: string): Promise<SpeechBatch> {
  return postJson(batchesUrl(), { project_id: projectId }, 'Failed to start generating all speech');
}

export async function getActiveSpeechBatch(projectId: string): Promise<SpeechBatch | null> {
  const response = await fetch(batchesUrl(`/active?project_id=${encodeURIComponent(projectId)}`));
  if (!response.ok) return readApiError(response, 'Failed to load the running speech batch');
  return response.json() as Promise<SpeechBatch | null>;
}

export async function getSpeechBatch(projectId: string, batchId: string): Promise<SpeechBatch> {
  const response = await fetch(batchesUrl(`/${encodeURIComponent(batchId)}?project_id=${encodeURIComponent(projectId)}`));
  if (!response.ok) return readApiError(response, 'Failed to load speech progress');
  return response.json() as Promise<SpeechBatch>;
}

export function retryFailedSpeechBatch(projectId: string, batchId: string): Promise<SpeechBatch> {
  return postJson(batchesUrl(`/${encodeURIComponent(batchId)}/retry-failed`), { project_id: projectId }, 'Failed to retry the failed lines');
}

export function cancelSpeechBatch(projectId: string, batchId: string): Promise<SpeechBatch> {
  return postJson(batchesUrl(`/${encodeURIComponent(batchId)}/cancel`), { project_id: projectId }, 'Failed to stop the batch');
}
