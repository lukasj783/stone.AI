"use client";

import type { JSX } from 'react';
import { AlertCircle, AudioLines, Image as ImageIcon, Loader2, Plus, Scissors, Video, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FIELD_BOX, Field, ToggleRow } from '@/components/workspace/ControlsForm';
import {
  REFERENCE_KINDS,
  type ReferenceKind,
  type ReferenceLimits,
  maxOf,
  referenceToken,
  tokensFor,
} from '@/lib/workspace/video-references';
import type { ReferenceEntry } from './useReferenceMedia';

const KIND = {
  image: { label: 'Image', Icon: ImageIcon, accept: 'image/png,image/jpeg,image/webp' },
  video: { label: 'Video', Icon: Video, accept: 'video/mp4,video/quicktime' },
  audio: { label: 'Audio', Icon: AudioLines, accept: 'audio/mpeg,audio/wav,audio/x-wav' },
} as const;

const num = (value: number) => `${Math.round(value * 10) / 10}`;
const secs = (value: number) => `${num(value)}s`;

/** A sent file's length, and for a cut, which part of the original it is. */
function ReadyDetails({ item }: { item: ReferenceEntry }): JSX.Element {
  if (typeof item.seconds !== 'number') return <>{KIND[item.kind].label}</>;
  if (item.trimFailed) {
    return <span className="text-amber-400">{secs(item.seconds)} · could not trim</span>;
  }
  if (item.trimmedFrom !== undefined && typeof item.originalSeconds === 'number') {
    const from = item.trimmedFrom;
    return (
      <span title={`Kept ${secs(from)} to ${secs(from + item.seconds)} of ${secs(item.originalSeconds)}`} className="min-w-0 leading-snug">
        {secs(item.seconds)} · <span className="text-violet-300">trimmed</span> {num(from)}–{secs(from + item.seconds)} of {secs(item.originalSeconds)}
      </span>
    );
  }
  return <>{secs(item.seconds)}</>;
}

/** Asks before a file too long for the model is cut. */
function TrimQuestion({ kind, seconds, target, modelName, onTrim, onCancel }: {
  kind: ReferenceKind;
  seconds: number;
  target: number;
  modelName: string;
  onTrim: () => void;
  onCancel: () => void;
}): JSX.Element {
  const what = kind === 'video' ? 'video' : 'audio';
  return (
    <div role="group" aria-label="Trim to fit" className="mt-1.5 rounded-md border border-amber-500/30 bg-amber-500/5 p-2">
      <p className="text-[11px] leading-snug text-zinc-300">
        This {what} is <span className="font-semibold text-amber-300">{secs(seconds)}</span>, too long for {modelName}.
        {' '}Cut it to its best <span className="font-semibold text-zinc-100">{secs(target)}</span>? The part with the most
        {kind === 'video' ? ' sound and action' : ' sound'} is kept.
      </p>
      <div className="mt-2 flex justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          title="Keep the whole file. It stays too long for this model until you trim it or pick another model."
          className="rounded-md px-2.5 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onTrim}
          className="flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-violet-500"
        >
          <Scissors size={11} aria-hidden />Trim to {secs(target)}
        </button>
      </div>
    </div>
  );
}

interface ReferenceMediaFieldProps {
  limits: ReferenceLimits | undefined;
  items: readonly ReferenceEntry[];
  onAdd: (kind: ReferenceKind, files: File[]) => void;
  onRemove: (id: string) => void;
  /** The selected model's name, for the trim question. */
  modelName: string;
  /** Files too long for the model, waiting for an answer, with the length they would be cut to. */
  trimQuestions: ReadonlyMap<string, number>;
  /** Sends the whole file: "Cancel" on the trim question, or "Use full" on a trimmed file. */
  onUseFull: (id: string, kind: ReferenceKind) => void;
  /** Allows the file to be cut to fit the model. */
  onTrim: (id: string) => void;
  /** Adds a reference's prompt tag, such as "@Image 1", to the prompt. */
  onInsertToken: (token: string) => void;
  problems: readonly string[];
  keepOriginalSound: boolean;
  onKeepOriginalSoundChange: (keep: boolean) => void;
}

/**
 * Images, videos and audio the model should follow, each with the tag the prompt uses
 * for it. Shown for models that take references, or while references are attached.
 */
export function ReferenceMediaField({
  limits,
  items,
  onAdd,
  onRemove,
  modelName,
  trimQuestions,
  onUseFull,
  onTrim,
  onInsertToken,
  problems,
  keepOriginalSound,
  onKeepOriginalSoundChange,
}: ReferenceMediaFieldProps): JSX.Element {
  const tokens = tokensFor(limits?.tokenStyle ?? null, items);
  const kinds = REFERENCE_KINDS.filter((kind) => maxOf(limits, kind) > 0);
  const examples = kinds.map((kind) => referenceToken(limits?.tokenStyle ?? null, kind, 0)).filter(Boolean);
  const hasVideos = items.some((item) => item.kind === 'video');

  return (
    <Field label="References" aside={<span className="text-[10px] text-zinc-600">optional</span>}>
      <div className="space-y-2">
        {kinds.length > 0 && (
          <div className={cn('grid gap-2', kinds.length === 3 ? 'grid-cols-3' : kinds.length === 2 ? 'grid-cols-2' : 'grid-cols-1')}>
            {kinds.map((kind) => {
              const { label, Icon, accept } = KIND[kind];
              const count = items.filter((item) => item.kind === kind).length;
              const most = maxOf(limits, kind);
              const full = count >= most;
              return (
                <label
                  key={kind}
                  aria-disabled={full}
                  title={full ? `This model takes up to ${most}` : `Add ${label.toLowerCase()} references`}
                  className={cn(
                    FIELD_BOX,
                    'flex h-9 items-center justify-center gap-1.5 px-2 text-xs font-semibold',
                    full ? 'cursor-not-allowed text-zinc-600' : 'cursor-pointer text-zinc-300 hover:border-zinc-600 hover:text-white',
                  )}
                >
                  <Plus size={12} aria-hidden />
                  <Icon size={12} aria-hidden />
                  {label}
                  <span className="tabular-nums text-[10px] font-medium text-zinc-500">{count}/{most}</span>
                  <input
                    type="file"
                    accept={accept}
                    multiple={most - count > 1}
                    disabled={full}
                    className="hidden"
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []).slice(0, Math.max(0, most - count));
                      if (files.length) onAdd(kind, files);
                      event.target.value = '';
                    }}
                  />
                </label>
              );
            })}
          </div>
        )}

        {items.length > 0 && (
          <ul className={cn(FIELD_BOX, 'divide-y divide-zinc-800 overflow-hidden')}>
            {items.map((item) => {
              const { Icon } = KIND[item.kind];
              const token = tokens.get(item.id) ?? null;
              const trimTo = trimQuestions.get(item.id);
              const asking = trimTo !== undefined && typeof item.originalSeconds === 'number';
              return (
                <li key={item.id} className="px-2 py-1.5">
                  <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-zinc-800 text-zinc-400">
                    {item.kind === 'image'
                      // eslint-disable-next-line @next/next/no-img-element -- a local blob preview, not a page image
                      ? <img src={item.previewUrl} alt="" className="h-full w-full object-cover" />
                      : <Icon size={14} aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-zinc-200">{item.name}</span>
                    <span className="flex items-center gap-1 text-[10px] text-zinc-500">
                      {asking && typeof item.originalSeconds === 'number' && item.status === 'pending' && (
                        <span className="text-amber-400">{secs(item.originalSeconds)} · too long</span>
                      )}
                      {!asking && (item.status === 'reading' || item.status === 'pending') && <><Loader2 size={10} className="animate-spin" aria-hidden />Reading length…</>}
                      {item.status === 'trimming' && (
                        <span className="flex items-center gap-1 text-violet-300">
                          <Scissors size={10} aria-hidden />Finding the best part and trimming…
                        </span>
                      )}
                      {item.status === 'uploading' && <><Loader2 size={10} className="animate-spin" aria-hidden />Uploading…</>}
                      {item.status === 'failed' && <span className="flex items-center gap-1 text-red-300"><AlertCircle size={10} aria-hidden />Upload failed</span>}
                      {item.status === 'ready' && <ReadyDetails item={item} />}
                    </span>
                  </span>
                  {item.status === 'ready' && item.trimmedFrom !== undefined && (
                    <button
                      type="button"
                      onClick={() => onUseFull(item.id, item.kind)}
                      title="Send the whole file instead of the trimmed part"
                      className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                    >
                      Use full
                    </button>
                  )}
                  {item.status === 'ready' && item.keepOriginal && (
                    <button
                      type="button"
                      onClick={() => onTrim(item.id)}
                      title="Cut it to the best part that fits this model"
                      className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-violet-300 transition-colors hover:bg-zinc-800 hover:text-violet-200"
                    >
                      <Scissors size={10} aria-hidden />Trim
                    </button>
                  )}
                  {token && (
                    <button
                      type="button"
                      onClick={() => onInsertToken(token)}
                      title="Add to prompt"
                      className="shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-violet-300 transition-colors hover:border-violet-500 hover:text-violet-200"
                    >
                      {token}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemove(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="shrink-0 rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <X size={12} aria-hidden />
                  </button>
                  </div>
                  {asking && (
                    <TrimQuestion
                      kind={item.kind}
                      seconds={item.originalSeconds as number}
                      target={trimTo}
                      modelName={modelName}
                      onTrim={() => onTrim(item.id)}
                      onCancel={() => onUseFull(item.id, item.kind)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {examples.length > 0 && (
          <p className="text-[11px] text-zinc-500">
            Name them in your prompt as {examples.join(', ')}. Click a tag to add it.
          </p>
        )}

        {limits?.keepsOriginalSound && hasVideos && (
          <ToggleRow
            label="Keep video sound"
            description="Use the reference videos' own sound instead of new audio"
            checked={keepOriginalSound}
            onChange={onKeepOriginalSoundChange}
          />
        )}

        {problems.length > 0 && (
          <ul role="alert" className="space-y-1 text-[11px] font-medium text-amber-400">
            {problems.map((problem, index) => <li key={index}>{problem}</li>)}
          </ul>
        )}
      </div>
    </Field>
  );
}
