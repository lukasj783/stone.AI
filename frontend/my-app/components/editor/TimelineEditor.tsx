"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { Cloud, Loader2, Pause, Play, Redo, Undo } from 'lucide-react';
import { AssetTab, UploadedAsset } from '@/components/editor/types';
import { AssetLibrary } from '@/components/editor/AssetLibrary';
import { TimelineFooter } from '@/components/editor/TimelineFooter';
import { DynamicVideoPlayer } from '@/components/editor/DynamicVideoPlayer';
import { DynamicAudioPlayer } from '@/components/editor/DynamicAudioPlayer';
import { isTimelineElementActive, readLocalMediaDuration, MAX_FILE_SIZE, MAX_FILE_SIZE_MB, STORAGE_BUCKET } from '@/components/editor/mediaUtils';
import { useTimeline } from '@/components/editor/useTimeline';
import { formatTime } from '@/components/editor/utils';
import { INITIAL_TIMELINE_STATE, type TimelineState } from '@/lib/types/layers.types';
import { supabase } from '@/lib/supabaseClient';
import { getShotTimelineClips } from '@/lib/api/video-generation';
import { mergeShotClips } from '@/lib/workspace/timeline-shots';

interface TimelineEditorProps {
  /** The studio project whose timeline this edits. */
  projectId: string;
  projectName: string;
}

const EMPTY_ASSETS: Record<AssetTab, UploadedAsset[]> = { video: [], image: [], music: [], voice: [], text: [] };
const IDLE: Record<AssetTab, 'idle' | 'uploading' | 'success' | 'error'> = {
  video: 'idle', image: 'idle', music: 'idle', voice: 'idle', text: 'idle',
};
const NO_ERRORS: Record<AssetTab, string | null> = { video: null, image: null, music: null, voice: null, text: null };

/**
 * The multi-track timeline editor (asset library, preview and tracks) for one studio project.
 * It loads and saves that project's `timeline_state`; the studio's own top bar opens, creates
 * and renames projects.
 */
export function TimelineEditor({ projectId, projectName }: TimelineEditorProps) {
  const [activeTab, setActiveTab] = useState<AssetTab>('music');
  const [assets, setAssets] = useState(EMPTY_ASSETS);
  const [uploadStatus, setUploadStatus] = useState(IDLE);
  const [uploadError, setUploadError] = useState(NO_ERRORS);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** How many Shot List videos were added on opening; shown until the timeline is saved. */
  const [shotsAdded, setShotsAdded] = useState(0);

  const { tl, setTl, canUndo, canRedo, undo, redo, addElementToTrack, removeElement, splitElement, updateElement } = useTimeline();
  // The tracks as last loaded or saved, to tell whether there are unsaved changes.
  const [savedTracks, setSavedTracks] = useState<string | null>(null);
  const isDirty = loadState === 'ready' && savedTracks !== null && JSON.stringify(tl.tracks) !== savedTracks;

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
      const saved = (data?.timeline_state as TimelineState | null) ?? INITIAL_TIMELINE_STATE;
      // Shot videos added from the Shot List since the last visit join the video track. If they
      // cannot be fetched, the timeline still opens as saved.
      const clips = await getShotTimelineClips(projectId).catch((clipError: unknown) => {
        console.error('Failed to load the Shot List videos for the timeline:', clipError);
        return [];
      });
      if (cancelled) return;
      const { state, added } = mergeShotClips(saved, clips);
      setTl({ ...state, isPlaying: false });
      // Compare against the saved tracks, so newly added shots show as unsaved.
      setSavedTracks(JSON.stringify(saved.tracks));
      setShotsAdded(added);
      setLoadState('ready');
    })();
    return () => { cancelled = true; };
  }, [projectId, setTl]);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    setSaveError(null);
    const { error } = await supabase.from('projects').update({ timeline_state: tl }).eq('id', projectId);
    setIsSaving(false);
    if (error) {
      console.error('Failed to save the timeline:', error);
      setSaveError('Could not save the timeline. Try again.');
      return;
    }
    setSavedTracks(JSON.stringify(tl.tracks));
    setShotsAdded(0);
  }, [projectId, tl]);

  const togglePlay = useCallback(() => setTl((prev) => ({ ...prev, isPlaying: !prev.isPlaying })), [setTl]);
  const seek = useCallback((time: number) => {
    setTl((prev) => ({ ...prev, currentTime: Math.max(0, Math.min(time, prev.totalDuration)) }));
  }, [setTl]);
  const seekToStart = useCallback(() => seek(0), [seek]);
  const zoomIn = useCallback(() => setTl((prev) => ({ ...prev, zoomLevel: Math.min(1000, prev.zoomLevel + 20) })), [setTl]);
  const zoomOut = useCallback(() => setTl((prev) => ({ ...prev, zoomLevel: Math.max(0.1, prev.zoomLevel - 20) })), [setTl]);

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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-zinc-800 bg-[#09090b] text-zinc-300 my-3">
      {/* Toolbar: the studio top bar handles projects, so only editing actions live here. */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-800 bg-[#18181b] px-4">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-white">{projectName}</span>
          <span className="text-xs text-zinc-500">Timeline</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${isDirty ? 'bg-red-500' : 'bg-green-500'}`}
            title={isDirty ? 'Unsaved changes' : 'All saved'}
          />
          <div className="ml-2 flex items-center gap-1 border-l border-zinc-800 pl-3">
            <button aria-label="Undo" onClick={undo} disabled={!canUndo}
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-30">
              <Undo size={16} />
            </button>
            <button aria-label="Redo" onClick={redo} disabled={!canRedo}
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
          {!saveError && shotsAdded > 0 && (
            <span role="status" className="text-xs text-violet-300">
              Added {shotsAdded} shot video{shotsAdded === 1 ? '' : 's'} from the Shot List. Save to keep {shotsAdded === 1 ? 'it' : 'them'}.
            </span>
          )}
        </div>
        <button aria-label={tl.isPlaying ? 'Pause' : 'Play'} title="Play/Pause" onClick={togglePlay}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-800 text-white transition-colors hover:bg-zinc-700">
          {tl.isPlaying ? <Pause size={14} /> : <Play size={14} className="ml-0.5 fill-white" />}
        </button>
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
          handleAddToTimeline={(asset) => addElementToTrack(tl.tracks[0].id, asset)}
        />

        <section className="relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-[#18181b]">
          <div className="relative flex aspect-9/16 h-full max-h-137.5 flex-col justify-between overflow-hidden border border-zinc-900 bg-black shadow-2xl">
            <div className="absolute inset-0 z-0">
              {tl.tracks.map(track => track.elements.filter((el) => isTimelineElementActive(el, tl.currentTime)).map(el => {
                if (track.type === 'video' || el.assetType === 'video') return <DynamicVideoPlayer key={el.id} element={el} isPlaying={tl.isPlaying} currentTime={tl.currentTime} />;
                if (track.type === 'image' || el.assetType === 'image') return <div key={el.id} className="absolute inset-0 z-10 pointer-events-none" style={{ opacity: el.opacity / 100 }}><Image src={el.assetUrl} alt={el.assetName} fill className="object-cover" unoptimized /></div>;
                if (track.type === 'audio' || el.assetType === 'audio') return <DynamicAudioPlayer key={el.id} element={el} isPlaying={tl.isPlaying} currentTime={tl.currentTime} />;
                if (track.type === 'text' || track.type === 'caption' || el.assetType === 'text') return <div key={el.id} className="absolute inset-x-4 bottom-16 z-50 pointer-events-none flex flex-col items-center justify-end h-full"><div className="bg-black/80 px-4 py-2 rounded-lg backdrop-blur-sm border border-white/20 shadow-2xl mb-12"><p className="text-white font-black text-center text-lg">{el.textContent || el.assetName}</p></div></div>;
                return null;
              }))}
            </div>
            <div className="absolute bottom-4 left-4 z-50 rounded border border-zinc-700 bg-black/70 px-3 py-1.5 font-mono text-xs text-zinc-300 shadow-md">
              {formatTime(tl.currentTime)} / {formatTime(tl.totalDuration)}
            </div>
          </div>
        </section>
      </main>

      <TimelineFooter
        tl={tl}
        setTl={setTl}
        seekToStart={seekToStart}
        togglePlay={togglePlay}
        seek={seek}
        splitElement={splitElement}
        zoomOut={zoomOut}
        zoomIn={zoomIn}
        toggleTrackMute={() => {}}
        toggleTrackLock={() => {}}
        handleTimelineDrop={(e, trackId) => {
          const assetData = e.dataTransfer.getData('application/json');
          if (assetData) addElementToTrack(trackId, JSON.parse(assetData));
        }}
        updateElement={updateElement}
        removeElement={removeElement}
        moveElementToTrack={() => {}}
        duplicateElement={() => {}}
      />
    </div>
  );
}
