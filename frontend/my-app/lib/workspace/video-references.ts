/**
 * Reference media (images, videos, audio) for text-to-video models: how many each model
 * takes, how its prompt names them, and what stops a request before it reaches WaveSpeed.
 * Limits come from each model's WaveSpeed docs; the backend checks the counts again.
 */

export type ReferenceKind = 'image' | 'video' | 'audio';

export const REFERENCE_KINDS: readonly ReferenceKind[] = ['image', 'video', 'audio'];

/**
 * How a model's prompt names its references, numbered per kind in upload order:
 * "spaced" is "@Image 1" (Seedance), "joined" is "@Image1" (Kling), "plain" is "Image 1" (Wan).
 */
export type ReferenceTokenStyle = 'spaced' | 'joined' | 'plain';

export interface ReferenceLimits {
  images: number;
  videos: number;
  audios: number;
  /** Null when the prompt does not name references. */
  tokenStyle: ReferenceTokenStyle | null;
  /** Longest total length of all reference videos, in seconds. */
  maxVideoSeconds?: number;
  /** Longest total length of all reference audio, in seconds. */
  maxAudioSeconds?: number;
  /** Shortest and longest length of each reference video, in seconds. */
  videoClipSeconds?: readonly [number, number];
  /** Shortest and longest length of each reference audio, in seconds. */
  audioClipSeconds?: readonly [number, number];
  /** Longest total of reference video length plus the clip being made, in seconds. */
  maxVideoPlusOutputSeconds?: number;
  /** Can keep a reference video's own sound instead of making new audio. */
  keepsOriginalSound?: boolean;
}

export interface ReferenceItem {
  id: string;
  kind: ReferenceKind;
  name: string;
  /**
   * reading: finding a video or audio file's length. pending: length known, waiting to be
   * trimmed or uploaded. trimming: cutting it to fit the model. Then uploading, ready or failed.
   */
  status: 'reading' | 'pending' | 'trimming' | 'uploading' | 'ready' | 'failed';
  /** Public URL once uploaded. */
  url?: string;
  /** Length of the file being sent, once read; null when it could not be read. */
  seconds?: number | null;
  /** Length of the file as added, before any trim. */
  originalSeconds?: number | null;
  /** Set when the file sent is a cut of the original: where the cut starts, in the original. */
  trimmedFrom?: number;
  /** The user chose the full file; it is not trimmed again. */
  keepOriginal?: boolean;
  /** The user agreed to cut this file; later re-fits (another model, another duration) need no new answer. */
  trimApproved?: boolean;
}

/** Whether the item is still being read, trimmed or uploaded. */
export function isBusy(item: ReferenceItem): boolean {
  return item.status === 'reading' || item.status === 'pending' || item.status === 'trimming' || item.status === 'uploading';
}

const KIND_WORD: Record<ReferenceKind, string> = { image: 'Image', video: 'Video', audio: 'Audio' };

/** How messages name one and several references of a kind. */
const NOUN: Record<ReferenceKind, [string, string]> = {
  image: ['reference image', 'reference images'],
  video: ['reference video', 'reference videos'],
  audio: ['reference audio clip', 'reference audio clips'],
};

export function maxOf(limits: ReferenceLimits | undefined, kind: ReferenceKind): number {
  if (!limits) return 0;
  return kind === 'image' ? limits.images : kind === 'video' ? limits.videos : limits.audios;
}

/** How the prompt names the `index`th (0-based) reference of a kind, or null if it does not. */
export function referenceToken(style: ReferenceTokenStyle | null, kind: ReferenceKind, index: number): string | null {
  const word = KIND_WORD[kind];
  const n = index + 1;
  if (style === 'spaced') return `@${word} ${n}`;
  if (style === 'joined') return `@${word}${n}`;
  if (style === 'plain') return `${word} ${n}`;
  return null;
}

/** Each item's prompt token, numbered within its kind in list order. */
export function tokensFor(style: ReferenceTokenStyle | null, items: readonly ReferenceItem[]): Map<string, string | null> {
  const seen: Record<ReferenceKind, number> = { image: 0, video: 0, audio: 0 };
  const tokens = new Map<string, string | null>();
  for (const item of items) tokens.set(item.id, referenceToken(style, item.kind, seen[item.kind]++));
  return tokens;
}

const secs = (value: number) => `${Math.round(value * 10) / 10}s`;

/**
 * What stops these references from being sent to `modelName` for a clip of `outputSeconds`.
 * Files still uploading are not problems; the page waits for them separately.
 */
export function referenceProblems(
  limits: ReferenceLimits | undefined,
  items: readonly ReferenceItem[],
  outputSeconds: number,
  modelName: string,
): string[] {
  const problems: string[] = [];
  for (const item of items) {
    if (item.status === 'failed') problems.push(`${item.name} did not upload. Remove it and try again.`);
  }

  for (const kind of REFERENCE_KINDS) {
    const count = items.filter((item) => item.kind === kind).length;
    const most = maxOf(limits, kind);
    if (count > most) {
      const [one, many] = NOUN[kind];
      problems.push(most === 0
        ? `${modelName} takes no ${many}. Remove ${count === 1 ? 'it' : 'them'} or pick another model.`
        : `${modelName} takes up to ${most} ${most === 1 ? one : many}. Remove ${count - most}.`);
    }
  }
  if (!limits) return unique(problems);

  const lengths = (kind: ReferenceKind) => items
    .filter((item) => item.kind === kind && typeof item.seconds === 'number')
    .map((item) => ({ name: item.name, seconds: item.seconds as number }));
  const videos = lengths('video');
  const audios = lengths('audio');
  const total = (list: { seconds: number }[]) => list.reduce((sum, item) => sum + item.seconds, 0);

  for (const [list, range, kind] of [[videos, limits.videoClipSeconds, 'video'], [audios, limits.audioClipSeconds, 'audio']] as const) {
    if (!range) continue;
    for (const item of list) {
      if (item.seconds < range[0] || item.seconds > range[1]) {
        problems.push(`${item.name} is ${secs(item.seconds)}; ${modelName} takes ${kind} clips of ${range[0]}–${range[1]}s.`);
      }
    }
  }
  if (limits.maxVideoSeconds !== undefined && total(videos) > limits.maxVideoSeconds) {
    problems.push(`Reference videos add up to ${secs(total(videos))}; ${modelName} takes up to ${limits.maxVideoSeconds}s in all.`);
  }
  if (limits.maxAudioSeconds !== undefined && total(audios) > limits.maxAudioSeconds) {
    problems.push(`Reference audio adds up to ${secs(total(audios))}; ${modelName} takes up to ${limits.maxAudioSeconds}s in all.`);
  }
  if (limits.maxVideoPlusOutputSeconds !== undefined && videos.length > 0) {
    const combined = total(videos) + outputSeconds;
    if (combined > limits.maxVideoPlusOutputSeconds) {
      problems.push(`Reference videos (${secs(total(videos))}) plus the ${outputSeconds}s clip come to ${secs(combined)}; ${modelName} allows up to ${limits.maxVideoPlusOutputSeconds}s.`);
    }
  }
  return unique(problems);
}

/** One copy of each message: the same file added twice, or two files with one name, read the same. */
function unique(problems: string[]): string[] {
  return [...new Set(problems)];
}

/**
 * How long each video and audio reference should be for this model, from its full length:
 * cut to the longest clip it takes, then, when the clips of a kind add up to more than the
 * model's total (or, for videos, the total left beside a `outputSeconds` clip), all shortened
 * in proportion. A clip that would end up shorter than the shortest the model takes is left
 * out: trimming cannot fix it, and referenceProblems names it.
 */
export function desiredLengths(
  limits: ReferenceLimits | undefined,
  items: readonly ReferenceItem[],
  outputSeconds: number,
): Map<string, number> {
  const desired = new Map<string, number>();
  if (!limits) return desired;

  for (const kind of ['video', 'audio'] as const) {
    const range = kind === 'video' ? limits.videoClipSeconds : limits.audioClipSeconds;
    let cap = (kind === 'video' ? limits.maxVideoSeconds : limits.maxAudioSeconds) ?? Infinity;
    if (kind === 'video' && limits.maxVideoPlusOutputSeconds !== undefined) {
      cap = Math.min(cap, Math.max(0, limits.maxVideoPlusOutputSeconds - outputSeconds));
    }
    const clips = items
      .filter((item) => item.kind === kind && typeof item.originalSeconds === 'number')
      .map((item) => ({ id: item.id, length: Math.min(item.originalSeconds as number, range?.[1] ?? Infinity) }));
    const total = clips.reduce((sum, clip) => sum + clip.length, 0);
    const scale = total > cap ? cap / total : 1;
    for (const clip of clips) {
      const length = Math.floor(clip.length * scale * 10) / 10;
      if (length >= (range?.[0] ?? 0.5)) desired.set(clip.id, length);
    }
  }
  return desired;
}

/** Within this many seconds, a clip already has the length it needs. */
const LENGTH_TOLERANCE = 0.3;

/**
 * What to do with a video or audio reference whose wanted length is `desired`
 * (see desiredLengths): cut it, ask the user before its first cut, put back the full file,
 * or leave it as it is.
 */
export function trimAction(item: ReferenceItem, desired: number | undefined): 'trim' | 'ask' | 'restore' | 'none' {
  if (desired === undefined || item.keepOriginal || typeof item.originalSeconds !== 'number') return 'none';
  const needsCut = desired < item.originalSeconds - 0.05;
  const isCut = item.trimmedFrom !== undefined;
  if (!needsCut) return isCut ? 'restore' : 'none';
  if (isCut && typeof item.seconds === 'number' && Math.abs(item.seconds - desired) <= LENGTH_TOLERANCE) return 'none';
  return item.trimApproved ? 'trim' : 'ask';
}

/** The uploaded URLs of one kind, in list order. */
export function urlsOf(items: readonly ReferenceItem[], kind: ReferenceKind): string[] {
  return items.filter((item) => item.kind === kind && item.url).map((item) => item.url as string);
}
