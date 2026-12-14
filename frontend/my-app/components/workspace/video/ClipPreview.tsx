"use client";
/* eslint-disable @next/next/no-img-element -- results are provider or Supabase URLs, shown as they are */

import { useEffect, useLayoutEffect, useRef, useState, type JSX, type RefObject } from 'react';
import { Check, Copy, Download, Loader, Maximize2, RotateCcw, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import DeleteConfirmationModal from '@/components/ui/DeleteConfirmationModal';
import ImagePreviewModal from '@/components/ui/ImagePreviewModal';
import { deleteImageResult } from '@/lib/api/image-generation';
import { deleteVideoResult } from '@/lib/api/video-generation';
import { downloadFileName, downloadImage } from '@/lib/workspace/image-files';
import { clipFacts, clipMaker, timeAgo, type ClipInfo } from '@/lib/workspace/video-clips';

const ACTION =
  'flex h-7 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white';
const DELETE_ACTION =
  'flex h-7 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] font-semibold text-zinc-300 transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300';

/** Prompts longer than this get a More/Less switch; shorter ones fit in two lines. */
const LONG_PROMPT = 160;

const isImage = (clip: ClipInfo) => clip.kind === 'image';

/** The stage is never shorter than this, in pixels, even on a short screen. */
const MIN_STAGE = 192;
/** Room kept between the bottom of the details and the bottom of the window, in pixels. */
const SCREEN_MARGIN = 16;

/**
 * The tallest the stage can be while what sits under it (the details and the row of results)
 * still fits on screen, with the page scrolled to the top. Measured again when the window, the
 * page or the details change size, such as when a long prompt is expanded.
 */
function useStageMaxHeight(
  stageRef: RefObject<HTMLDivElement | null>,
  footerRef: RefObject<HTMLDivElement | null>,
  active: boolean,
): number | undefined {
  const [maxHeight, setMaxHeight] = useState<number>();

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const footer = footerRef.current;
    if (!active || !stage || !footer) return;

    const measure = () => {
      const stageTop = stage.getBoundingClientRect().top + window.scrollY;
      const room = window.innerHeight - stageTop - footer.offsetHeight - SCREEN_MARGIN;
      setMaxHeight(Math.max(MIN_STAGE, Math.floor(room)));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(footer);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [active, stageRef, footerRef]);

  return maxHeight;
}

/** Saves the clip as a file; opens it in a new tab when the browser cannot fetch it. */
async function downloadClip(clip: ClipInfo, tool: string, index: number) {
  if (isImage(clip)) {
    await downloadImage(clip.url, downloadFileName({ tool, model: clip.modelName, url: clip.url, index }));
    return;
  }
  try {
    const response = await fetch(clip.url);
    if (!response.ok) throw new Error(String(response.status));
    const href = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement('a'), { href, download: `${clip.modelName.replace(/\W+/g, '-')}-${clip.id}.mp4` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  } catch {
    window.open(clip.url, '_blank', 'noopener');
  }
}

/** Model, settings, time, prompt and actions for one result. */
function ClipDetails({
  clip,
  onDownload,
  onOpen,
  onReuse,
  onDelete,
}: {
  clip: ClipInfo;
  onDownload: () => void;
  onOpen?: () => void;
  onReuse?: (clip: ClipInfo) => void;
  onDelete?: () => void;
}): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const maker = clipMaker(clip);
  const when = timeAgo(clip.createdAt);
  const facts = clipFacts(clip);
  const long = clip.prompt.length > LONG_PROMPT;
  const noun = isImage(clip) ? 'image' : 'clip';

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(clip.prompt);
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard refused (no permission or not a secure page): nothing to show.
    }
  };

  return (
    <div className="flex shrink-0 gap-3 border-t border-zinc-900 px-4 py-3">
      {clip.sourceImageUrl && (
        <img src={clip.sourceImageUrl} alt="Start frame" className="h-12 w-12 shrink-0 rounded-lg border border-zinc-800 object-cover" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 text-[11px] leading-5 text-zinc-500">
            <span className="font-semibold text-zinc-100">{clip.modelName}</span>
            {maker && <span> · {maker}</span>}
            {facts.map((fact) => <span key={fact}> · {fact}</span>)}
            {when && <span> · {when}</span>}
          </p>
          <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
            {onOpen && (
              <button type="button" onClick={onOpen} className={ACTION} title="Open full size, with zoom and compare">
                <Maximize2 size={12} aria-hidden />Open
              </button>
            )}
            <button type="button" onClick={onDownload} className={ACTION} title={`Download this ${noun}`}>
              <Download size={12} aria-hidden />Download
            </button>
            {clip.prompt && (
              <button type="button" onClick={copyPrompt} className={ACTION} title="Copy the prompt">
                {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
                {copied ? 'Copied' : 'Copy prompt'}
              </button>
            )}
            {onReuse && (
              <button type="button" onClick={() => onReuse(clip)} className={ACTION} title={`Put this ${noun}'s prompt and settings back in the form`}>
                <RotateCcw size={12} aria-hidden />Reuse
              </button>
            )}
            {onDelete && (
              <button type="button" onClick={onDelete} className={DELETE_ACTION} title={`Delete this ${noun}`}>
                <Trash2 size={12} aria-hidden />Delete
              </button>
            )}
          </div>
        </div>
        {clip.prompt && (
          <p className="text-[11px] leading-relaxed text-zinc-300">
            <span className={cn(!expanded && 'line-clamp-2')}>{clip.prompt}</span>
            {long && (
              <button type="button" onClick={() => setExpanded((open) => !open)} className="font-semibold text-zinc-500 hover:text-zinc-300">
                {expanded ? 'Less' : 'More'}
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

/** Covers the stage while a new result is being made. */
function BusyCover({ label, progress }: { label: string; progress?: number }): JSX.Element {
  return (
    <div role="status" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/70 text-center backdrop-blur-sm">
      <Loader size={22} className="animate-spin text-zinc-300" aria-hidden />
      <p className="max-w-xs px-6 text-xs font-semibold text-zinc-200">{label}</p>
      {progress !== undefined && (
        <div className="h-1 w-40 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-zinc-200 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * The results of a Video or Image tool: the chosen one large (a player for clips, the picture
 * for images), its details beneath, and the others in a row to pick from. The stage fills the
 * panel, but stops growing where the details and the row would leave the screen, so they stay
 * in view. Images open full size in the image viewer, and can be held against the picture they
 * were made from.
 */
export function ClipPreview({
  clips,
  selectedId,
  onSelect,
  onReuse,
  tool = 'result',
  busy,
  onDelete,
}: {
  clips: readonly ClipInfo[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Puts a result's prompt and settings back in the form; no Reuse button without it. */
  onReuse?: (clip: ClipInfo) => void;
  /** Names image downloads and the viewer's actions, e.g. "create". */
  tool?: string;
  /** Shown over the stage while a new result is being made. */
  busy?: { label: string; progress?: number } | null;
  /**
   * Drops a result from the page's list once it is deleted from the server; no Delete buttons
   * without it.
   */
  onDelete?: (clip: ClipInfo) => void;
}): JSX.Element | null {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ClipInfo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  // Pixel sizes of images as they load, by id; models rarely say what size they made.
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const stageRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);

  const index = Math.max(0, clips.findIndex((item) => item.id === selectedId));
  const found = clips[index];
  const stageMaxHeight = useStageMaxHeight(stageRef, footerRef, Boolean(found || busy));
  if (!found && !busy) return null;

  const clip = found && isImage(found) && !found.dimensions && sizes[found.id] ? { ...found, dimensions: sizes[found.id] } : found;
  const image = clip && isImage(clip);
  const noun = clips.some(isImage) ? 'images' : 'clips';
  const showing = clip && comparing && clip.beforeUrl ? clip.beforeUrl : clip?.url;

  const stopComparing = () => setComparing(false);

  const askToDelete = (target: ClipInfo) => {
    setDeleteError(null);
    setPendingDelete(target);
  };

  const confirmDelete = async () => {
    if (!pendingDelete || !onDelete) return;
    setDeleting(true);
    try {
      await (isImage(pendingDelete) ? deleteImageResult(pendingDelete.url) : deleteVideoResult(pendingDelete.url));
      if (pendingDelete.id === clip?.id) {
        setViewerOpen(false);
        setComparing(false);
      }
      onDelete(pendingDelete);
      setPendingDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete it. Try again.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };
  const pendingNoun = pendingDelete && isImage(pendingDelete) ? 'image' : 'clip';

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* The stage takes whatever height the details and the row of results leave, up to what
          keeps them on screen. */}
      <div ref={stageRef} className="relative min-h-48 w-full flex-1 bg-black" style={{ maxHeight: stageMaxHeight }}>
        {clip && !image && (
          <video key={clip.url} src={clip.url} controls autoPlay loop playsInline className="absolute inset-0 h-full w-full object-contain" />
        )}
        {clip && image && showing && (
          <>
            <button
              type="button"
              onClick={() => setViewerOpen(true)}
              aria-label="Open the image full size"
              className="absolute inset-0 flex items-center justify-center p-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-500"
            >
              <img
                key={showing}
                src={showing}
                alt={comparing ? 'Before' : clip.prompt ? `Result: ${clip.prompt.slice(0, 80)}` : 'Result'}
                onLoad={(event) => {
                  if (comparing) return;
                  const { naturalWidth, naturalHeight } = event.currentTarget;
                  if (naturalWidth && naturalHeight) setSizes((known) => ({ ...known, [clip.id]: `${naturalWidth} × ${naturalHeight}` }));
                }}
                className="max-h-full max-w-full object-contain"
              />
            </button>
            {clip.beforeUrl && (
              <button
                type="button"
                className="absolute left-3 top-3 rounded-lg border border-zinc-700 bg-zinc-900/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-zinc-800"
                onPointerDown={() => setComparing(true)}
                onPointerUp={stopComparing}
                onPointerLeave={stopComparing}
                onKeyDown={(event) => { if (event.key === ' ' || event.key === 'Enter') setComparing(true); }}
                onKeyUp={stopComparing}
                onBlur={stopComparing}
              >
                {comparing ? 'Before' : 'Hold to see before'}
              </button>
            )}
          </>
        )}
        {busy && <BusyCover label={busy.label} progress={busy.progress} />}
      </div>

      <div ref={footerRef} className="shrink-0">
        {clip && (
          <ClipDetails
            key={clip.id}
            clip={clip}
            onDownload={() => void downloadClip(clip, tool, index)}
            onOpen={image ? () => setViewerOpen(true) : undefined}
            onReuse={onReuse}
            onDelete={onDelete ? () => askToDelete(clip) : undefined}
          />
        )}

        {deleteError && (
          <p role="alert" className="shrink-0 border-t border-zinc-900 px-4 py-2 text-[11px] font-medium text-red-400">
            {deleteError}
          </p>
        )}

        {clips.length > 1 && (
          <div className="shrink-0 border-t border-zinc-900 px-4 py-3">
            <ul aria-label={`Recent ${noun}`} className="flex gap-2 overflow-x-auto pb-1">
              {clips.map((item) => {
                const selected = item.id === clip?.id;
                const itemIsImage = isImage(item);
                return (
                  <li key={item.id} className="group relative shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelect(item.id)}
                      aria-pressed={selected}
                      aria-label={`${itemIsImage ? 'Show' : 'Play'} ${item.modelName} ${itemIsImage ? 'image' : 'clip'}${item.prompt ? `: ${item.prompt.slice(0, 60)}` : ''}`}
                      title={item.prompt || item.modelName}
                      className={cn(
                        'relative block h-14 overflow-hidden rounded-lg border-2 bg-black transition-colors outline-none focus-visible:ring-2 focus-visible:ring-zinc-500',
                        itemIsImage ? 'aspect-square' : 'aspect-video',
                        selected ? 'border-blue-500' : 'border-zinc-800 opacity-70 hover:border-zinc-600 hover:opacity-100',
                      )}
                    >
                      {itemIsImage ? (
                        <img src={item.url} alt="" loading="lazy" className="pointer-events-none h-full w-full object-cover" />
                      ) : (
                        // #t=0.1 shows a first frame as the thumbnail without playing the clip.
                        <video src={`${item.url}#t=0.1`} preload="metadata" muted playsInline tabIndex={-1} className="pointer-events-none h-full w-full object-cover" />
                      )}
                      {/* The player is using this clip, and the browser may not load a second copy for the
                          thumbnail, so the label stands in for its frame. */}
                      {selected && !itemIsImage && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[10px] font-bold uppercase tracking-wide text-white">
                          Playing
                        </span>
                      )}
                    </button>
                    {onDelete && (
                      <button
                        type="button"
                        onClick={() => askToDelete(item)}
                        aria-label={`Delete this ${itemIsImage ? 'image' : 'clip'}`}
                        title={`Delete this ${itemIsImage ? 'image' : 'clip'}`}
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-md bg-black/75 text-zinc-300 opacity-0 transition-opacity hover:bg-red-500 hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Trash2 size={11} aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {image && (
        <ImagePreviewModal
          isOpen={viewerOpen}
          onClose={() => setViewerOpen(false)}
          images={clips.map((item) => ({
            id: item.id,
            url: item.url,
            prompt: item.prompt,
            model: item.modelName,
            provider: item.provider,
            aspect_ratio: item.aspectRatio ?? undefined,
            beforeUrl: item.beforeUrl ?? undefined,
          }))}
          selectedIndex={index}
          onNavigate={(next) => { const target = clips[next]; if (target) onSelect(target.id); }}
          showToolActions
          tool={tool}
        />
      )}

      {onDelete && (
        <DeleteConfirmationModal
          isOpen={pendingDelete !== null}
          title={`Delete this ${pendingNoun}?`}
          message={`It is removed from this page and from your Asset library. This cannot be undone.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          isPending={deleting}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}
