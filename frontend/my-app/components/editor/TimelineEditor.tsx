"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { Cloud, Loader2, Pause, Play, Redo, Undo } from 'lucide-react';
import { AssetTab, UploadedAsset } from '@/components/editor/types';
import { AssetLibrary } from '@/components/editor/AssetLibrary';
import { ClipInspector } from '@/components/editor/ClipInspector';
import { TimelineFooter } from '@/components/editor/TimelineFooter';
import { DynamicVideoPlayer } from '@/components/editor/DynamicVideoPlayer';
import { DynamicAudioPlayer } from '@/components/editor/DynamicAudioPlayer';
import { readLocalMediaDuration, MAX_FILE_SIZE, MAX_FILE_SIZE_MB, STORAGE_BUCKET } from '@/components/editor/mediaUtils';
import { useTimeline } from '@/components/editor/useTimeline';
import { formatTime } from '@/components/editor/utils';
import { INITIAL_TIMELINE_STATE, type TimelineAspectRatio, type TimelineFormat, type TimelineState, type TrackRole } from '@/lib/types/layers.types';
import { supabase } from '@/lib/supabaseClient';
import { getShotTimelineClips } from '@/lib/api/video-generation';
import { mergeShotClips } from '@/lib/workspace/timeline-shots';
import { advancePlayhead, contentEnd, togglePlayback } from '@/lib/workspace/timeline-playback';
import { acceptsAsset, addMarker, linkedIds, trackForAsset, trackOf, withDuration } from '@/lib/workspace/timeline-edit';
import { applyFormat, formatForVideoType, FORMAT_PRESETS } from '@/lib/workspace/timeline-formats';
import { adjacentMarker, MAX_ZOOM, MIN_ZOOM } from '@/lib/workspace/timeline-view';
import { clipMix, isActiveAt, layerOf, speechAt } from '@/lib/workspace/timeline-mix';
import { formatTimecode, fpsOf, gridModeOf } from '@/lib/workspace/timeline-snap';

interface TimelineEditorProps {
  /** The studio project whose timeline this edits. */
  projectId: string;
  projectName: string;
  /** The Studio project's video type; a new timeline starts with its preset. */
  videoType?: string | null;
}

const EMPTY_ASSETS: Record<AssetTab, UploadedAsset[]> = { video: [], image: [], music: [], voice: [], text: [] };
const IDLE: Record<AssetTab, 'idle' | 'uploading' | 'success' | 'error'> = {
  video: 'idle', image: 'idle', music: 'idle', voice: 'idle', text: 'idle',
};
const NO_ERRORS: Record<AssetTab, string | null> = { video: null, image: null, music: null, voice: null, text: null };

const ASPECTS: readonly TimelineAspectRatio[] = ['9:16', '16:9', '1:1'];

/** Which tracks an asset from each library tab goes to first: a song to the Song track, a voice to Voiceover or Dialogue. */
const TAB_ROLES: Record<AssetTab, readonly TrackRole[]> = {
  music: ['song', 'music'],
  voice: ['voiceover', 'dialogue'],
  video: ['performance', 'main'],
  image: ['overlay'],
  text: ['captions'],
};
const RUNTIMES = [15, 30, 60, 90];
/** Each zoom step scales by this, so zooming is as quick on a two-hour film as on a 15-second ad. */
const ZOOM_STEP = 1.5;

const SELECT =
  'h-8 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-xs font-medium text-zinc-200 outline-none transition-colors hover:border-zinc-700 focus:border-blue-500';

/** The preview frame's size for each shape: tall and square fit the height, wide fits the width. */
const FRAME: Record<TimelineAspectRatio, string> = {
  '9:16': 'aspect-[9/16] h-full max-h-137.5',
  '1:1': 'aspect-square h-full max-h-137.5',
  '16:9': 'aspect-video w-full max-w-3xl',
};

/** What decides whether there are unsaved changes: the edit, not the playhead or zoom. */
function editKeyOf(state: TimelineState): string {
  return JSON.stringify([
    state.tracks, state.markers, state.bpm, state.beatOffset, state.aspectRatio, state.format, state.runtimeLimit,
    state.gridMode, state.fps, state.ripple,
  ]);
}

/** Keys typed into these do not trigger timeline shortcuts. */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

/**
 * The multi-track timeline editor (asset library, preview, clip settings and tracks) for one
 * studio project. It loads and saves that project's `timeline_state`; the studio's own top bar
 * opens, creates and renames projects. A format (music video, short film, ad) sets up the
 * preview shape, tracks, runtime and markers that kind of video needs.
 */
export function TimelineEditor({ projectId, projectName, videoType }: TimelineEditorProps) {
  const [activeTab, setActiveTab] = useState<AssetTab>('music');
  const [assets, setAssets] = useState(EMPTY_ASSETS);
  const [uploadStatus, setUploadStatus] = useState(IDLE);
  const [uploadError, setUploadError] = useState(NO_ERRORS);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** How many Shot List videos were added on opening; shown until the timeline is saved. */
  const [shotsAdded, setShotsAdded] = useState(0);
  /** Why an asset could not go on the timeline, shown briefly. */
  const [notice, setNotice] = useState<string | null>(null);

  const {
    tl, setTl, canUndo, canRedo, undo, redo, edit, beginEdit, resetHistory,
    addElementToTrack, removeElement, splitElement, duplicateElement, detachAudio, unlinkClip, updateElement,
  } = useTimeline();
  // The edit as last loaded or saved, to tell whether there are unsaved changes. Worked out
  // only when the edit changes, not on every frame the playhead moves.
  const [savedEdit, setSavedEdit] = useState<string | null>(null);
  const editKey = useMemo(
    () => editKeyOf(tl),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the edited fields matter, not the playhead
    [tl.tracks, tl.markers, tl.bpm, tl.beatOffset, tl.aspectRatio, tl.format, tl.runtimeLimit, tl.gridMode, tl.fps, tl.ripple],
  );
  const isDirty = loadState === 'ready' && savedEdit !== null && editKey !== savedEdit;
  // Read on load only: a later change of the project's type does not reload the timeline.
  const videoTypeRef = useRef(videoType);
  useEffect(() => { videoTypeRef.current = videoType; }, [videoType]);

  // Load this project's timeline once per project.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.from('projects').select('timeline_state').eq('id', projectId).single();
      if (cancelled) return;
      if (error) {
        console.error('Failed to load the timeline:', error);
        setLoadState('error');
        return;
      }
      const saved = withDuration((data?.timeline_state as TimelineState | null) ?? INITIAL_TIMELINE_STATE);
      // A timeline with no format yet starts with the preset for the project's video type: a
      // feature film gets film tracks at 24 fps, an educational video chapters. Unsaved until saved.
      const preset = saved.format ? undefined : formatForVideoType(videoTypeRef.current);
      const prepared = preset ? applyFormat(saved, preset) : saved;
      // Shot videos added from the Shot List since the last visit join the video track. If they
      // cannot be fetched, the timeline still opens as saved.
      const clips = await getShotTimelineClips(projectId).catch((clipError: unknown) => {
        console.error('Failed to load the Shot List videos for the timeline:', clipError);
        return [];
      });
      if (cancelled) return;
      const { state, added } = mergeShotClips(prepared, clips);
      setTl({ ...state, isPlaying: false });
      resetHistory();
      // Compare against the saved edit, so newly added shots show as unsaved.
      setSavedEdit(editKeyOf(saved));
      setShotsAdded(added);
      setLoadState('ready');
    })();
    return () => { cancelled = true; };
  }, [projectId, setTl, resetHistory]);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    setSaveError(null);
    const { error } = await supabase.from('projects').update({ timeline_state: { ...tl, isPlaying: false } }).eq('id', projectId);
    setIsSaving(false);
    if (error) {
      console.error('Failed to save the timeline:', error);
      setSaveError('Could not save the timeline. Try again.');
      return;
    }
    setSavedEdit(editKey);
    setShotsAdded(0);
  }, [projectId, tl, editKey]);

  // While playing, move the playhead on by the time each frame took; it stops at the end of the
  // last clip. The clips under the playhead follow it (DynamicVideoPlayer, DynamicAudioPlayer).
  useEffect(() => {
    if (!tl.isPlaying) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Cap a frame's step, so coming back to a background tab does not jump far ahead.
      const elapsed = Math.min((now - last) / 1000, 0.25);
      last = now;
      setTl((prev) => advancePlayhead(prev, elapsed));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [tl.isPlaying, setTl]);

  const togglePlay = useCallback(() => setTl(togglePlayback), [setTl]);
  const seek = useCallback((time: number) => {
    setTl((prev) => ({ ...prev, currentTime: Math.max(0, Math.min(time, prev.totalDuration)) }));
  }, [setTl]);
  const seekToStart = useCallback(() => seek(0), [seek]);
  const zoomIn = useCallback(() => setTl((prev) => ({ ...prev, zoomLevel: Math.min(MAX_ZOOM, prev.zoomLevel * ZOOM_STEP) })), [setTl]);
  const zoomOut = useCallback(() => setTl((prev) => ({ ...prev, zoomLevel: Math.max(MIN_ZOOM, prev.zoomLevel / ZOOM_STEP) })), [setTl]);
  /** Moves the playhead to the next marker, or back to the previous one. */
  const jumpToMarker = useCallback((direction: 1 | -1) => {
    setTl((prev) => {
      const time = adjacentMarker(prev.markers ?? [], prev.currentTime, direction);
      return time === null ? prev : { ...prev, currentTime: time };
    });
  }, [setTl]);

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice((current) => (current === message ? null : current)), 3000);
  }, []);

  /**
   * Puts an asset on the selected track when it takes it, else on the track its library tab
   * belongs to (a song on the Song track), else on the first track that takes it.
   */
  const addToTimeline = useCallback((asset: UploadedAsset) => {
    const selected = tl.tracks.find((t) => t.id === tl.selectedTrackId);
    const target = selected && acceptsAsset(selected, asset.type) ? selected : trackForAsset(tl, asset.type, TAB_ROLES[activeTab]);
    if (!target) {
      flash(`No track takes ${asset.type} clips. Add one with + Track under the track list.`);
      return;
    }
    addElementToTrack(target.id, asset);
  }, [tl, activeTab, addElementToTrack, flash]);

  // Keyboard shortcuts, as the toolbar's tooltips list them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || loadState !== 'ready') return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && key === 'y') { e.preventDefault(); redo(); return; }
      if (mod && key === 'd') { e.preventDefault(); if (tl.selectedElementId) duplicateElement(tl.selectedElementId); return; }
      if (mod || e.altKey) return;
      if (e.key === ' ') { e.preventDefault(); togglePlay(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && tl.selectedElementId) { e.preventDefault(); removeElement(tl.selectedElementId); return; }
      if (key === 's' && tl.selectedElementId) { splitElement(tl.selectedElementId); return; }
      if (key === 'm') { edit((prev) => addMarker(prev, prev.currentTime)); return; }
      if (e.key === '[' || e.key === ']') { jumpToMarker(e.key === ']' ? 1 : -1); return; }
      if (key === '=' || key === '+') { zoomIn(); return; }
      if (key === '-') { zoomOut(); return; }
      if (key === 'n') { setTl((prev) => ({ ...prev, snapEnabled: !prev.snapEnabled })); return; }
      if (key === 'r') { edit((prev) => ({ ...prev, ripple: !prev.ripple })); return; }
      const tool = ({ v: 'select', c: 'razor', h: 'hand' } as const)[key as 'v' | 'c' | 'h'];
      if (tool) setTl((prev) => ({ ...prev, activeTool: tool }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loadState, tl.selectedElementId, undo, redo, duplicateElement, removeElement, splitElement, togglePlay, edit, setTl, jumpToMarker, zoomIn, zoomOut]);

  const handleUpload = async (tab: AssetTab, files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validFiles = Array.from(files).filter((f) => {
      if (f.size > MAX_FILE_SIZE) {
        setUploadError((prev) => ({ ...prev, [tab]: `File "${f.name}" exceeds ${MAX_FILE_SIZE_MB}MB limit` }));
        return false;
      }
      return true;
    });
    if (validFiles.length === 0) return;

    setUploadStatus((prev) => ({ ...prev, [tab]: 'uploading' }));
    setUploadError((prev) => ({ ...prev, [tab]: null }));

    const newAssets: UploadedAsset[] = [];
    for (const file of validFiles) {
      try {
        const fileExt = file.name.split('.').pop();
        const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExt}`;
        const { error: storageError } = await supabase.storage.from(STORAGE_BUCKET).upload(fileName, file);
        if (storageError) throw storageError;

        const { data: publicUrlData } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(fileName);
        let assetType: 'video' | 'image' | 'audio' | 'text' = 'image';
        if (file.type.startsWith('video/')) assetType = 'video';
        else if (file.type.startsWith('audio/')) assetType = 'audio';
        else if (file.type.startsWith('text/') || file.name.endsWith('.txt') || tab === 'text') assetType = 'text';

        const duration = (assetType === 'video' || assetType === 'audio') ? await readLocalMediaDuration(file, assetType) : undefined;
        let textContent: string | undefined = undefined;
        if (assetType === 'text') { try { textContent = await file.text(); } catch (e) { console.error(e); } }

        newAssets.push({
          id: `${Date.now()}-${Math.random().toString(36).substring(2)}`,
          name: file.name,
          url: publicUrlData.publicUrl,
          type: assetType,
          size: file.size,
          duration,
          uploadedAt: Date.now(),
          textContent,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Upload failed';
        setUploadError((prev) => ({ ...prev, [tab]: message }));
        setUploadStatus((prev) => ({ ...prev, [tab]: 'error' }));
        return;
      }
    }
    setAssets((prev) => ({ ...prev, [tab]: [...prev[tab], ...newAssets] }));
    setUploadStatus((prev) => ({ ...prev, [tab]: 'success' }));
    setTimeout(() => setUploadStatus((prev) => ({ ...prev, [tab]: 'idle' })), 3000);
  };

  const handleRemoveAsset = (tab: AssetTab, assetId: string) => {
    setAssets((prev) => ({ ...prev, [tab]: prev[tab].filter((a) => a.id !== assetId) }));
  };

  if (loadState === 'loading') {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading timeline…</div>;
  }
  if (loadState === 'error') {
    return <div className="flex flex-1 items-center justify-center text-sm text-red-300">Could not load this project&apos;s timeline.</div>;
  }

  const selectedTrack = tl.selectedElementId ? trackOf(tl, tl.selectedElementId) ?? null : null;
  const selectedElement = selectedTrack?.elements.find((el) => el.id === tl.selectedElementId) ?? null;
  const aspect = tl.aspectRatio ?? '9:16';
  const isEmpty = tl.tracks.every((t) => t.elements.length === 0);
  const showClock = (seconds: number) => (gridModeOf(tl) === 'timecode' ? formatTimecode(seconds, fpsOf(tl)) : formatTime(seconds));
  const speech = speechAt(tl, tl.currentTime);
  const runtimeOver = tl.runtimeLimit ? contentEnd(tl.tracks) > tl.runtimeLimit + 0.01 : false;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-zinc-800 bg-[#09090b] text-zinc-300 my-3">
      {/* Toolbar: the studio top bar handles projects, so only editing actions live here. */}
      <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-[#18181b] px-4 py-2">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-white">{projectName}</span>
          <span className="text-xs text-zinc-500">Timeline</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${isDirty ? 'bg-red-500' : 'bg-green-500'}`}
            title={isDirty ? 'Unsaved changes' : 'All saved'}
          />
          <div className="ml-2 flex items-center gap-1 border-l border-zinc-800 pl-3">
            <button aria-label="Undo" title="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo}
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-30">
              <Undo size={16} />
            </button>
            <button aria-label="Redo" title="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={!canRedo}
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-30">
              <Redo size={16} />
            </button>
          </div>
          <button
            onClick={() => void handleSave()}
            disabled={isSaving || !isDirty}
            className="flex items-center gap-2 text-sm font-medium text-zinc-300 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Cloud size={16} />}
            <span>{isSaving ? 'Saving…' : isDirty ? 'Save' : 'Saved'}</span>
          </button>
          {saveError && <span role="alert" className="text-xs text-red-300">{saveError}</span>}
          {!saveError && notice && <span role="status" className="text-xs text-amber-300">{notice}</span>}
          {!saveError && !notice && shotsAdded > 0 && (
            <span role="status" className="text-xs text-violet-300">
              Added {shotsAdded} shot video{shotsAdded === 1 ? '' : 's'} from the Shot List. Save to keep {shotsAdded === 1 ? 'it' : 'them'}.
            </span>
          )}
        </div>

        {/* What kind of video this is: sets up the tracks, shape, runtime and markers it needs. */}
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            Format
            <select
              aria-label="Video format"
              className={SELECT}
              value={tl.format ?? 'custom'}
              title={FORMAT_PRESETS.find((p) => p.id === tl.format)?.description ?? 'Set up the tracks, shape and runtime for a kind of video'}
              onChange={(e) => {
                const format = e.target.value as TimelineFormat;
                edit((prev) => (format === 'custom' ? { ...prev, format } : applyFormat(prev, format)));
              }}
            >
              <option value="custom">Custom</option>
              {FORMAT_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            Shape
            <select
              aria-label="Preview shape"
              className={SELECT}
              value={aspect}
              onChange={(e) => edit((prev) => ({ ...prev, aspectRatio: e.target.value as TimelineAspectRatio }))}
            >
              {ASPECTS.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            Runtime
            <select
              aria-label="Runtime limit"
              className={`${SELECT} ${runtimeOver ? 'border-red-500/60 text-red-300' : ''}`}
              value={tl.runtimeLimit ?? ''}
              title={runtimeOver ? 'The clips run past this runtime' : 'The length the video must fit, shown as a red line'}
              onChange={(e) => edit((prev) => ({ ...prev, runtimeLimit: e.target.value ? Number(e.target.value) : null }))}
            >
              <option value="">None</option>
              {RUNTIMES.map((seconds) => <option key={seconds} value={seconds}>{seconds}s</option>)}
            </select>
          </label>
          <button aria-label={tl.isPlaying ? 'Pause' : 'Play'} title="Play/Pause (Space)" onClick={togglePlay}
            className="ml-1 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-800 text-white transition-colors hover:bg-zinc-700">
            {tl.isPlaying ? <Pause size={14} /> : <Play size={14} className="ml-0.5 fill-white" />}
          </button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 gap-4 bg-[#09090b] p-4">
        <AssetLibrary
          activeTab={activeTab}
          assets={assets}
          uploadStatus={uploadStatus}
          uploadError={uploadError}
          setActiveTab={setActiveTab}
          handleUpload={handleUpload}
          handleRemoveAsset={handleRemoveAsset}
          handleDragStart={(e, asset) => e.dataTransfer.setData('application/json', JSON.stringify(asset))}
          handleAddToTimeline={addToTimeline}
        />

        <section className="relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-[#18181b] p-3">
          <div className={`relative overflow-hidden border border-zinc-900 bg-black shadow-2xl ${FRAME[aspect]}`}>
            {tl.tracks.map((track, trackIndex) => track.elements.filter((el) => isActiveAt(el, tl.currentTime)).map((el) => {
              const mix = clipMix(tl, track, el, tl.currentTime, speech);
              const zIndex = layerOf(tl, trackIndex);
              if (el.assetType === 'audio') {
                return <DynamicAudioPlayer key={el.id} element={el} isPlaying={tl.isPlaying} currentTime={tl.currentTime} volume={mix.volume} />;
              }
              if (!mix.visible) return null;
              if (el.assetType === 'video') {
                return <DynamicVideoPlayer key={el.id} element={el} isPlaying={tl.isPlaying} currentTime={tl.currentTime} volume={mix.volume} opacity={mix.opacity} zIndex={zIndex} />;
              }
              if (el.assetType === 'image') {
                return (
                  <div key={el.id} className="pointer-events-none absolute inset-0" style={{ opacity: mix.opacity, zIndex }}>
                    <Image src={el.assetUrl} alt={el.assetName} fill className="object-cover" unoptimized />
                  </div>
                );
              }
              return (
                <div key={el.id} className="pointer-events-none absolute inset-x-4 bottom-10 flex justify-center" style={{ opacity: mix.opacity, zIndex }}>
                  <p className="rounded-lg border border-white/20 bg-black/80 px-4 py-2 text-center text-lg font-black text-white shadow-2xl backdrop-blur-sm">
                    {el.textContent || el.text || el.assetName}
                  </p>
                </div>
              );
            }))}
            <div className="absolute bottom-3 left-3 z-[999] rounded border border-zinc-700 bg-black/70 px-2.5 py-1 font-mono text-[11px] text-zinc-300 shadow-md">
              {showClock(tl.currentTime)} / {showClock(Math.max(contentEnd(tl.tracks), tl.runtimeLimit ?? 0))}
            </div>
          </div>

          {/* A new, empty timeline: offer a starting layout for the kind of video. */}
          {isEmpty && !tl.format && (
            <div className="absolute inset-0 z-[1000] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
              <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
                <h2 className="text-sm font-bold text-white">What are you making?</h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Each starts the same timeline with the tracks and switches that kind of video needs. You can change any of it later.
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {FORMAT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => edit((prev) => applyFormat(prev, preset.id))}
                      className="rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-left transition-colors hover:border-blue-500/60 hover:bg-zinc-900/60"
                    >
                      <span className="block text-xs font-semibold text-zinc-100">{preset.label}</span>
                      <span className="mt-1 block text-[11px] leading-snug text-zinc-500">{preset.description}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => edit((prev) => ({ ...prev, format: 'custom' }))}
                    className="rounded-xl border border-dashed border-zinc-800 p-3 text-left transition-colors hover:border-zinc-600"
                  >
                    <span className="block text-xs font-semibold text-zinc-100">Blank</span>
                    <span className="mt-1 block text-[11px] leading-snug text-zinc-500">One track of each kind, timecode grid, ripple off.</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        <ClipInspector
          element={selectedElement}
          track={selectedTrack}
          linkedCount={selectedElement ? linkedIds(tl, selectedElement.id).length : 0}
          onBegin={beginEdit}
          onChange={(updates) => selectedElement && updateElement(selectedElement.id, updates, { record: false })}
          onToggleLock={() => selectedElement && updateElement(selectedElement.id, { locked: !selectedElement.locked })}
          onDetachAudio={() => selectedElement && detachAudio(selectedElement.id)}
          onUnlink={() => selectedElement && unlinkClip(selectedElement.id)}
        />
      </main>

      <TimelineFooter
        tl={tl}
        setTl={setTl}
        edit={edit}
        beginEdit={beginEdit}
        seekToStart={seekToStart}
        togglePlay={togglePlay}
        seek={seek}
        splitElement={splitElement}
        zoomOut={zoomOut}
        zoomIn={zoomIn}
        jumpToMarker={jumpToMarker}
        handleTimelineDrop={(e, trackId) => {
          const assetData = e.dataTransfer.getData('application/json');
          if (!assetData) return;
          const asset = JSON.parse(assetData) as UploadedAsset;
          const track = tl.tracks.find((t) => t.id === trackId);
          if (!track) return;
          if (!acceptsAsset(track, asset.type)) { flash(`${track.label} does not take ${asset.type} clips.`); return; }
          addElementToTrack(trackId, asset);
        }}
        removeElement={removeElement}
        duplicateElement={duplicateElement}
      />
    </div>
  );
}
