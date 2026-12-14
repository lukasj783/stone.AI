/**
 * A made video clip or image and what is known about how it was made, for the results preview
 * of the Video and Image tools: the large player or picture, its details strip and the row of
 * recent results.
 */

export interface ClipInfo {
  id: string;
  /** What the URL holds; a video when not given. */
  kind?: 'video' | 'image';
  url: string;
  /** WaveSpeed model id. */
  model: string;
  modelName: string;
  /** The model's maker, for models whose id does not name it ("nanobanana"). */
  maker?: string;
  /** Who ran the model, "WaveSpeed" or "Replicate", for the image viewer. */
  provider?: string;
  prompt: string;
  /** "Motion Transfer" or "Lip Sync", where the tool has modes. */
  mode?: string;
  duration?: number | null;
  resolution?: string | null;
  /** Pixel size, "1024 × 768". */
  dimensions?: string | null;
  /** Null when the output follows the input's shape. */
  aspectRatio?: string | null;
  /** Null when unknown or when the model makes no audio choice. */
  audio?: boolean | null;
  references?: number;
  createdAt?: string | null;
  /** The image the clip started from, when there is one. */
  sourceImageUrl?: string | null;
  /** The picture before the tool changed it, for holding to compare. */
  beforeUrl?: string | null;
}

/** A saved row of the video_generations table. */
export interface VideoGenerationRow {
  id: number;
  model: string | null;
  prompt: string | null;
  result_video_url: string | null;
  created_at: string | null;
  aspect_ratio?: string | null;
  duration?: number | null;
  resolution?: string | null;
}

/** The companies that make the video models, by the first part of a WaveSpeed model id. */
const MAKERS: Record<string, string> = {
  bytedance: 'ByteDance',
  kwaivgi: 'Kuaishou',
  alibaba: 'Alibaba',
  google: 'Google',
  'sand-ai': 'Sand AI',
  'wavespeed-ai': 'WaveSpeed',
};

export function makerName(modelId: string): string | undefined {
  return MAKERS[modelId.split('/')[0]?.toLowerCase() ?? ''];
}

/** The clip's maker: the one it names, else the one its model id names. */
export function clipMaker(clip: Pick<ClipInfo, 'maker' | 'model'>): string | undefined {
  return clip.maker || makerName(clip.model);
}

/** The clip's settings as short labels, in a fixed order: "5s", "1080p", "16:9", "Audio", "3 references". */
export function clipFacts(clip: ClipInfo): string[] {
  const facts: string[] = [];
  if (clip.mode) facts.push(clip.mode);
  if (clip.duration) facts.push(`${clip.duration}s`);
  if (clip.resolution) facts.push(clip.resolution === '4k' ? '4K' : clip.resolution);
  if (clip.dimensions) facts.push(clip.dimensions);
  if (clip.aspectRatio) facts.push(clip.aspectRatio);
  if (clip.audio === true) facts.push('Audio');
  if (clip.audio === false) facts.push('No audio');
  if (clip.references) facts.push(`${clip.references} reference${clip.references === 1 ? '' : 's'}`);
  return facts;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "just now", "2 min ago", "3 h ago", "2 days ago", then the date; null when unknown. */
export function timeAgo(iso: string | null | undefined, now: number = Date.now()): string | null {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  const date = new Date(then);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

/**
 * A saved generation as a clip, or null when it has no video. `modelInfo` names the model and
 * says whether its output follows the input's shape, in which case the saved aspect ratio,
 * which the model ignored, is dropped.
 */
export function clipFromHistoryRow(
  row: VideoGenerationRow,
  modelInfo: (modelId: string) => { name: string; aspectFollowsInput?: boolean } | undefined,
): ClipInfo | null {
  if (!row.result_video_url) return null;
  const model = row.model ?? '';
  const info = modelInfo(model);
  return {
    id: String(row.id),
    url: row.result_video_url,
    model,
    modelName: info?.name ?? (model || 'Unknown model'),
    prompt: row.prompt ?? '',
    duration: row.duration ?? null,
    resolution: row.resolution ?? null,
    aspectRatio: info?.aspectFollowsInput ? null : row.aspect_ratio ?? null,
    createdAt: row.created_at,
  };
}
