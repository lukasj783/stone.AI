import React, { useMemo, useRef, useCallback, useState } from 'react';
import Image from 'next/image';
import {
  SkipBack, SkipForward, Pause, Play, Scissors,
  ZoomOut, ZoomIn, EyeOff, Eye, Volume2, VolumeX, Lock, Unlock, Plus, X, Video,
  MousePointer2, Magnet, Copy, Trash2, Bookmark, Music2, Link2, Loader2, WandSparkles, ArrowRightLeft,
  ChevronLeft, ChevronRight, Maximize2,
} from 'lucide-react';
import type { TimelineElement, TimelineMarkerKind, TimelineState, TimelineTool, TimelineTrackType, TrackRole } from '@/lib/types/layers.types';
import { formatTime, TRACK_ICON_MAP, TRACK_COLOR_MAP } from './utils';
import { TimelineMicroWaveform } from './TimelineMicroWaveform';
import { VideoTimelineFilmstrip } from './VideoTimelineFilmstrip';
import {
  addMarker, addTrack, contentEnd, isFrozen, linkedIds, MARKER_NAMES, moveClip, removeMarker, removeTrack,
  toggleTrackFlag, trackCodes, trimClip, updateMarker,
} from '@/lib/workspace/timeline-edit';
import { formatPreset } from '@/lib/workspace/timeline-formats';
import { clipsInWindow, fitZoom, inWindow, MAX_ZOOM, MIN_ZOOM, showsDetail, visibleWindow } from '@/lib/workspace/timeline-view';
import {
  beatTimes, formatTimecode, fpsOf, FRAME_RATES, gridModeOf, MAX_BPM, MIN_BPM, rulerStep, SNAP_PIXELS,
  snapClipToGrid, snapPoints, snapToGrid, validBpm,
} from '@/lib/workspace/timeline-snap';
import { detectTempo } from '@/lib/workspace/timeline-tempo';

type EditOptions = { record?: boolean };

export interface TimelineFooterProps {
  tl: TimelineState;
  /** Changes the state without an undo step: playhead, zoom, tool, selection. */
  setTl: React.Dispatch<React.SetStateAction<TimelineState>>;
  /** Changes the edit, as one undo step unless `record` is false. */
  edit: (change: (prev: TimelineState) => TimelineState, options?: EditOptions) => void;
  /** Records one undo step for a drag that then edits with `record: false`. */
  beginEdit: () => void;
  seekToStart: () => void;
  togglePlay: () => void;
  seek: (time: number) => void;
  splitElement: (elementId: string, time?: number) => void;
  zoomOut: () => void;
  zoomIn: () => void;
  /** Moves the playhead to the next marker (1) or the previous one (-1). */
  jumpToMarker: (direction: 1 | -1) => void;
  handleTimelineDrop: (e: React.DragEvent, trackId: string) => void;
  removeElement: (elementId: string) => void;
  duplicateElement: (elementId: string) => void;
}

/** Width of the track names column, in pixels; the ruler is indented by it. */
const HEADER_WIDTH = 120;
/** Beat lines closer together than this, in pixels, are not drawn. */
const MIN_BEAT_GAP = 6;
/** The view is re-measured each time it scrolls this far, in pixels, not on every scroll event. */
const VIEW_STEP = 200;

const MARKER_COLORS: Record<TimelineMarkerKind, string> = {
  marker: 'bg-yellow-400 text-yellow-950',
  beat: 'bg-fuchsia-400 text-fuchsia-950',
  section: 'bg-violet-400 text-violet-950',
  scene: 'bg-sky-400 text-sky-950',
  hook: 'bg-emerald-400 text-emerald-950',
  cta: 'bg-orange-400 text-orange-950',
  chapter: 'bg-teal-400 text-teal-950',
};
const MARKER_LINES: Record<TimelineMarkerKind, string> = {
  marker: 'bg-yellow-400/40',
  beat: 'bg-fuchsia-400/40',
  section: 'bg-violet-400/40',
  scene: 'bg-sky-400/40',
  hook: 'bg-emerald-400/40',
  cta: 'bg-orange-400/40',
  chapter: 'bg-teal-400/40',
};
const MARKER_KINDS = Object.keys(MARKER_NAMES) as TimelineMarkerKind[];

/** Tracks whose songs the tempo is found from, best first. */
const SONG_ROLES: readonly TrackRole[] = ['song', 'music'];

/**
 * The song's tempo and first beat on the timeline, found from the clip's audio file. A clip
 * played faster has a faster tempo; its first beat is placed where the clip puts it.
 */
async function findTempo(el: TimelineElement): Promise<{ bpm: number; beatOffset: number } | null> {
  const response = await fetch(el.assetUrl);
  if (!response.ok) throw new Error(`Could not load the song (${response.status}).`);
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await response.arrayBuffer());
    // Two minutes is plenty to find a steady beat.
    const samples = audio.getChannelData(0).subarray(0, audio.sampleRate * 120);
    const estimate = detectTempo(samples, audio.sampleRate);
    if (!estimate) return null;
    const speed = el.speed > 0 ? el.speed : 1;
    const bpm = Math.round(estimate.bpm * speed * 10) / 10;
    const beat = 60 / bpm;
    const firstBeat = el.startTime + (estimate.offset - el.trimStart) / speed;
    return { bpm, beatOffset: Math.round((((firstBeat % beat) + beat) % beat) * 1000) / 1000 };
  } finally {
    void context.close();
  }
}

const NEW_TRACK_TYPES: readonly { type: TimelineTrackType; label: string }[] = [
  { type: 'video', label: 'Video' },
  { type: 'audio', label: 'Audio' },
  { type: 'text', label: 'Text' },
  { type: 'image', label: 'Image' },
];

const TOOL_BUTTON = 'p-1.5 rounded-lg transition-colors';
const IDLE_BUTTON = 'text-zinc-400 hover:text-white hover:bg-zinc-700/60';
const TRACK_TOGGLE = 'flex h-5 w-5 items-center justify-center rounded transition-colors';

/**
 * Follows the mouse from a press on a clip or handle until it is released. `onMove` gets the
 * time moved in seconds; the first real move records one undo step, so a plain click records none.
 */
function trackDrag(
  e: React.MouseEvent,
  zoomLevel: number,
  beginEdit: () => void,
  onMove: (dx: number, me: MouseEvent) => void,
  onUp?: (dx: number, me: MouseEvent, moved: boolean) => void,
) {
  const startX = e.clientX;
  let moved = false;
  let lastUpdate = 0;
  const move = (me: MouseEvent) => {
    if (!moved) {
      if (Math.abs(me.clientX - startX) < 2) return;
      moved = true;
      beginEdit();
    }
    // At most ~30 updates a second.
    const now = performance.now();
    if (now - lastUpdate < 33) return;
    lastUpdate = now;
    onMove((me.clientX - startX) / zoomLevel, me);
  };
  const up = (me: MouseEvent) => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    if (moved) onMove((me.clientX - startX) / zoomLevel, me);
    onUp?.((me.clientX - startX) / zoomLevel, me, moved);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

export function TimelineFooter({
  tl,
  setTl,
  edit,
  beginEdit,
  seekToStart,
  togglePlay,
  seek,
  splitElement,
  zoomOut,
  zoomIn,
  jumpToMarker,
  handleTimelineDrop,
  removeElement,
  duplicateElement,
}: TimelineFooterProps) {
  const [addingTrack, setAddingTrack] = useState(false);
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [markerKind, setMarkerKind] = useState<TimelineMarkerKind | null>(null);
  const [tempoState, setTempoState] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });

  const gridMode = gridModeOf(tl);
  const fps = fpsOf(tl);
  const codes = useMemo(() => trackCodes(tl.tracks), [tl.tracks]);
  const kindToAdd = markerKind ?? formatPreset(tl.format)?.markerKind ?? 'marker';

  // What part of the timeline is in view. Only what is in it (plus a margin) is drawn, so a film
  // of a thousand shots scrolls as smoothly as an ad. The scroll position is rounded to
  // VIEW_STEP, so scrolling re-renders only every VIEW_STEP pixels.
  const [view, setView] = useState({ scrollLeft: 0, width: 1600 });
  const viewFrameRef = useRef(0);
  const viewWindow = useMemo(
    () => visibleWindow(view.scrollLeft, view.width + VIEW_STEP, tl.zoomLevel),
    [view.scrollLeft, view.width, tl.zoomLevel],
  );

  // Ruler labels: timecode, or seconds; spaced so they do not overlap; only those in view.
  const rulerTicks = useMemo(() => {
    const step = rulerStep(tl.zoomLevel, gridMode === 'timecode' ? 90 : 50);
    const first = Math.floor(viewWindow.start / step);
    const last = Math.floor(Math.min(tl.totalDuration, viewWindow.end) / step);
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => (first + i) * step);
  }, [tl.totalDuration, tl.zoomLevel, gridMode, viewWindow]);

  const timelineContentWidth = useMemo(() => tl.totalDuration * tl.zoomLevel, [tl.totalDuration, tl.zoomLevel]);
  const playheadLeft = useMemo(() => tl.currentTime * tl.zoomLevel, [tl.currentTime, tl.zoomLevel]);
  const snapThreshold = SNAP_PIXELS / tl.zoomLevel;

  // The beat grid, in beats mode: every beat when they are far enough apart, else every bar of four.
  const bpm = validBpm(tl.bpm);
  const beatLines = useMemo(() => {
    if (!bpm || gridMode !== 'beats') return [];
    const beats = beatTimes(bpm, tl.beatOffset ?? 0, tl.totalDuration);
    const beatGap = (60 / bpm) * tl.zoomLevel;
    const step = beatGap >= MIN_BEAT_GAP ? 1 : beatGap * 4 >= MIN_BEAT_GAP ? 4 : 0;
    if (!step) return [];
    return beats
      .map((time, i) => ({ time, bar: i % 4 === 0, number: Math.floor(i / 4) + 1 }))
      .filter((line, i) => i % step === 0 && inWindow(line.time, 0, viewWindow));
  }, [bpm, gridMode, tl.beatOffset, tl.totalDuration, tl.zoomLevel, viewWindow]);
  const barLabelGap = bpm ? (240 / bpm) * tl.zoomLevel : 0;

  /** Finds the song's tempo: the selected audio clip, else the song track's first clip, else any audio clip. */
  const detectSongTempo = async () => {
    const audioClips = tl.tracks.filter((t) => t.type === 'audio');
    const selected = audioClips.flatMap((t) => t.elements).find((el) => el.id === tl.selectedElementId);
    const song =
      selected ??
      SONG_ROLES.map((role) => audioClips.find((t) => t.role === role && t.elements.length > 0)?.elements[0]).find(Boolean) ??
      audioClips.flatMap((t) => t.elements)[0];
    if (!song) {
      setTempoState({ busy: false, note: 'Add the song to an audio track first.' });
      return;
    }
    setTempoState({ busy: true, note: null });
    try {
      const found = await findTempo(song);
      if (!found) {
        setTempoState({ busy: false, note: 'No steady beat found. Type the BPM instead.' });
        return;
      }
      edit((prev) => ({ ...prev, bpm: found.bpm, beatOffset: found.beatOffset, gridMode: 'beats' }));
      setTempoState({ busy: false, note: `${found.bpm} BPM from ${song.assetName}` });
    } catch (error) {
      setTempoState({ busy: false, note: error instanceof Error ? error.message : 'Could not read the song.' });
    }
  };

  // ─── High-Performance Seek / Scrub ─────────────────────────────────────────
  const playheadRef = useRef<HTMLDivElement>(null);
  const rulerPlayheadRef = useRef<HTMLDivElement>(null);
  const timelineContentRef = useRef<HTMLDivElement>(null);
  const tracksScrollRef = useRef<HTMLDivElement>(null);
  const rulerContentRef = useRef<HTMLDivElement>(null);
  const isScrubbingRef = useRef(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, scrollLeft: 0 });
  const lastSeekTimeRef = useRef<number>(0);

  /** Notes where the tracks are scrolled to and how wide they show, at most once a frame. */
  const measureView = useCallback(() => {
    if (viewFrameRef.current) return;
    viewFrameRef.current = requestAnimationFrame(() => {
      viewFrameRef.current = 0;
      const container = tracksScrollRef.current;
      if (!container) return;
      const scrollLeft = Math.floor(container.scrollLeft / VIEW_STEP) * VIEW_STEP;
      const width = Math.max(0, container.clientWidth - HEADER_WIDTH);
      setView((prev) => (prev.scrollLeft === scrollLeft && prev.width === width ? prev : { scrollLeft, width }));
    });
  }, []);

  React.useEffect(() => {
    const container = tracksScrollRef.current;
    if (!container) return;
    const observer = new ResizeObserver(measureView);
    observer.observe(container);
    measureView();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(viewFrameRef.current);
      viewFrameRef.current = 0;
    };
  }, [measureView]);

  // ─── Scroll Sync & Auto-Scroll ─────────────────────────────────────────────
  const handleTracksScroll = useCallback(() => {
    if (rulerContentRef.current && tracksScrollRef.current) {
      rulerContentRef.current.style.transform = `translateX(-${tracksScrollRef.current.scrollLeft}px)`;
    }
    measureView();
  }, [measureView]);

  /** Scrolls the tracks to a position, keeping the ruler in step. */
  const scrollTracksTo = useCallback((left: number) => {
    const container = tracksScrollRef.current;
    if (!container) return;
    container.scrollLeft = Math.max(0, left);
    if (rulerContentRef.current) rulerContentRef.current.style.transform = `translateX(-${container.scrollLeft}px)`;
    measureView();
  }, [measureView]);

  /** Fits everything (the clips, markers and runtime limit) in the view. */
  const zoomToFit = useCallback(() => {
    const container = tracksScrollRef.current;
    if (!container) return;
    const lastMarker = Math.max(0, ...(tl.markers ?? []).map((m) => m.time));
    const length = Math.max(contentEnd(tl.tracks), tl.runtimeLimit ?? 0, lastMarker) || tl.totalDuration;
    const zoomLevel = fitZoom(length * 1.02, container.clientWidth - HEADER_WIDTH);
    setTl((prev) => ({ ...prev, zoomLevel }));
    scrollTracksTo(0);
  }, [tl.markers, tl.tracks, tl.runtimeLimit, tl.totalDuration, setTl, scrollTracksTo]);

  // Mouse wheel horizontal scroll on tracks area
  const handleTracksWheel = useCallback((e: React.WheelEvent) => {
    if (!tracksScrollRef.current) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    tracksScrollRef.current.scrollBy({ left: delta * 2, behavior: 'auto' });
  }, []);

  // Keep the playhead in view: while playing, and when it jumps (to a marker, the end, or after zooming).
  React.useEffect(() => {
    const container = tracksScrollRef.current;
    if (!container || isScrubbingRef.current) return;
    const playheadPx = tl.currentTime * tl.zoomLevel;
    const visibleWidth = container.clientWidth - HEADER_WIDTH;
    const scrollLeft = container.scrollLeft;
    const marginPx = visibleWidth * 0.2;
    const ahead = tl.isPlaying ? marginPx : 0;

    if (playheadPx > scrollLeft + visibleWidth - ahead || playheadPx < scrollLeft) {
      scrollTracksTo(playheadPx - marginPx);
    }
  }, [tl.currentTime, tl.isPlaying, tl.zoomLevel, scrollTracksTo]);

  // ─── Hand Tool / Middle-Mouse Panning ──────────────────────────────────────
  const handlePanStart = useCallback((e: React.MouseEvent | MouseEvent, isMiddleMouse = false) => {
    if (!tracksScrollRef.current) return;
    if (!isMiddleMouse && tl.activeTool !== 'hand') return;
    if (isMiddleMouse && e.button !== 1) return;
    if (!isMiddleMouse && e.button !== 0) return;

    e.preventDefault();
    e.stopPropagation();
    isPanningRef.current = true;
    panStartRef.current = { x: e.clientX, scrollLeft: tracksScrollRef.current.scrollLeft };

    const cursorTarget = (e.currentTarget as HTMLElement);
    if (cursorTarget) cursorTarget.style.cursor = 'grabbing';

    const onMove = (me: MouseEvent) => {
      if (!isPanningRef.current || !tracksScrollRef.current) return;
      const dx = me.clientX - panStartRef.current.x;
      tracksScrollRef.current.scrollLeft = panStartRef.current.scrollLeft - dx;
      if (rulerContentRef.current) {
        rulerContentRef.current.style.transform = `translateX(-${tracksScrollRef.current.scrollLeft}px)`;
      }
    };

    const onUp = () => {
      isPanningRef.current = false;
      if (cursorTarget) cursorTarget.style.cursor = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [tl.activeTool]);

  // Convert a mouse clientX to a timeline time value
  const clientXToTime = useCallback((clientX: number): number => {
    if (!timelineContentRef.current) return 0;
    const rect = timelineContentRef.current.getBoundingClientRect();
    const x = clientX - rect.left;
    return Math.max(0, Math.min(x / tl.zoomLevel, tl.totalDuration));
  }, [tl.zoomLevel, tl.totalDuration]);

  // Instantly move playhead DOM elements (bypass React render) for 60fps scrubbing
  const movePlayheadDOM = useCallback((time: number) => {
    const px = time * tl.zoomLevel;
    if (playheadRef.current) playheadRef.current.style.transform = `translateX(${px}px)`;
    if (rulerPlayheadRef.current) rulerPlayheadRef.current.style.transform = `translateX(${px}px)`;
  }, [tl.zoomLevel]);

  // Sync playhead DOM elements during playback
  React.useEffect(() => {
    movePlayheadDOM(tl.currentTime);
  }, [tl.currentTime, movePlayheadDOM]);

  // Throttled seek: updates React state at most every ~33ms (30fps) during scrub
  const throttledSeek = useCallback((time: number) => {
    const now = performance.now();
    if (now - lastSeekTimeRef.current >= 33) {
      lastSeekTimeRef.current = now;
      seek(time);
    }
  }, [seek]);

  // Main scrub handler: mousedown on ruler or track area
  const handleScrubMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();

    const targetTime = clientXToTime(e.clientX);
    seek(targetTime);
    movePlayheadDOM(targetTime);
    isScrubbingRef.current = true;

    const onMove = (me: MouseEvent) => {
      if (!isScrubbingRef.current) return;
      const newTime = clientXToTime(me.clientX);
      movePlayheadDOM(newTime);
      throttledSeek(newTime);
    };

    const onUp = (me: MouseEvent) => {
      isScrubbingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const finalTime = clientXToTime(me.clientX);
      seek(finalTime);
      movePlayheadDOM(finalTime);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [clientXToTime, seek, movePlayheadDOM, throttledSeek]);

  // Playhead drag handler (dragging the playhead handle itself)
  const handlePlayheadMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    isScrubbingRef.current = true;

    const onMove = (me: MouseEvent) => {
      if (!isScrubbingRef.current) return;
      const newTime = clientXToTime(me.clientX);
      movePlayheadDOM(newTime);
      throttledSeek(newTime);
    };

    const onUp = (me: MouseEvent) => {
      isScrubbingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const finalTime = clientXToTime(me.clientX);
      seek(finalTime);
      movePlayheadDOM(finalTime);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [clientXToTime, seek, movePlayheadDOM, throttledSeek]);

  /** The track under a mouse position, by its row. */
  const trackIdAt = (clientY: number): string | undefined => {
    const rows = timelineContentRef.current?.querySelectorAll<HTMLElement>('[data-track-id]');
    for (const row of rows ?? []) {
      const rect = row.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) return row.dataset.trackId;
    }
    return undefined;
  };

  const markers = tl.markers ?? [];
  const sortedMarkers = useMemo(() => [...(tl.markers ?? [])].sort((a, b) => a.time - b.time), [tl.markers]);
  const markersInView = markers.filter((m) => m.id === editingMarkerId || inWindow(m.time, 0, viewWindow));
  const clock = (seconds: number) => (gridMode === 'timecode' ? formatTimecode(seconds, fps) : formatTime(seconds));

  return (
    <footer className="h-80 bg-[#121214] border-t border-zinc-800 flex flex-col shrink-0 z-10 w-full relative">
      {/* Timeline Toolbar — organized in rounded panels */}
      <div className="h-14 border-b border-zinc-800/80 flex items-center justify-between px-4 shrink-0 relative gap-3">

        {/* Time Display */}
        <div className="text-xs font-bold text-zinc-400 font-mono w-40 shrink-0">
          {gridMode === 'timecode' ? (
            <span className="text-blue-500">{formatTimecode(tl.currentTime, fps)}</span>
          ) : (
            <><span className="text-blue-500">{formatTime(tl.currentTime)}</span> / {formatTime(tl.totalDuration)}</>
          )}
        </div>

        {/* Tools Group */}
        <div className="flex items-center gap-1 bg-zinc-800/60 rounded-xl border border-zinc-700/40 px-1.5 py-1">
          {([
            { tool: 'select', label: 'Select tool', title: 'Select (V)', icon: <MousePointer2 size={15} /> },
            { tool: 'razor', label: 'Razor tool', title: 'Razor: click a clip to cut it there (C)', icon: <Scissors size={15} /> },
            { tool: 'hand', label: 'Hand tool', title: 'Hand / Pan (H)', icon: <SkipForward size={15} className="rotate-90" /> },
          ] as const).map(({ tool, label, title, icon }) => (
            <button
              key={tool}
              className={`${TOOL_BUTTON} ${tl.activeTool === tool ? 'bg-blue-600 text-white' : IDLE_BUTTON}`}
              aria-label={label}
              aria-pressed={tl.activeTool === tool}
              title={title}
              onClick={() => setTl((prev) => ({ ...prev, activeTool: tool as TimelineTool }))}
            >
              {icon}
            </button>
          ))}
          <div className="w-px h-5 bg-zinc-700/60 mx-0.5"></div>
          <button
            className={`${TOOL_BUTTON} ${tl.snapEnabled ? 'bg-blue-600/30 text-blue-400' : 'text-zinc-500 hover:text-white hover:bg-zinc-700/60'}`}
            aria-label="Toggle snap"
            aria-pressed={tl.snapEnabled}
            title={`Snap to clips, the playhead and markers, and to ${gridMode === 'beats' ? 'beats' : 'frames'} (N)`}
            onClick={() => setTl((prev) => ({ ...prev, snapEnabled: !prev.snapEnabled }))}
          >
            <Magnet size={15} />
          </button>
          <button
            className={`${TOOL_BUTTON} ${tl.ripple ? 'bg-blue-600/30 text-blue-400' : 'text-zinc-500 hover:text-white hover:bg-zinc-700/60'}`}
            aria-label="Ripple editing"
            aria-pressed={!!tl.ripple}
            title={tl.ripple
              ? 'Ripple on: trimming, deleting or duplicating a clip pulls or pushes the clips after it (R)'
              : 'Ripple off: nothing else moves, and a dropped clip overwrites what it lands on (R)'}
            onClick={() => edit((prev) => ({ ...prev, ripple: !prev.ripple }))}
          >
            <ArrowRightLeft size={15} />
          </button>
          <div className="w-px h-5 bg-zinc-700/60 mx-0.5"></div>
          {/* Grid: bars and beats for music, timecode and frames for films and ads. */}
          <div role="radiogroup" aria-label="Grid" className="flex rounded-lg bg-zinc-900/80 p-0.5">
            {(['beats', 'timecode'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={gridMode === mode}
                onClick={() => edit((prev) => ({ ...prev, gridMode: mode }))}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${gridMode === mode ? 'bg-zinc-700 text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
                title={mode === 'beats' ? 'Bars and beats from the tempo; clips snap to beats' : 'HH:MM:SS:FF; clips snap to frames'}
              >
                {mode === 'beats' ? 'Beats' : 'Timecode'}
              </button>
            ))}
          </div>
          {gridMode === 'beats' ? (
            <div className="flex items-center gap-1 pl-1">
              <label className="flex items-center gap-1 text-[10px] font-semibold text-zinc-500" title={`Song tempo, ${MIN_BPM}–${MAX_BPM}`}>
                <Music2 size={13} className={bpm ? 'text-violet-400' : ''} aria-hidden />
                <input
                  type="number"
                  aria-label="Tempo in beats per minute"
                  placeholder="BPM"
                  min={MIN_BPM}
                  max={MAX_BPM}
                  value={tl.bpm ?? ''}
                  onFocus={beginEdit}
                  onChange={(e) => {
                    const value = e.target.value === '' ? null : Number(e.target.value);
                    edit((prev) => ({ ...prev, bpm: value }), { record: false });
                  }}
                  className="w-12 rounded-md border border-zinc-700/60 bg-zinc-900 px-1 py-0.5 text-[11px] text-zinc-200 outline-none focus:border-violet-500"
                />
              </label>
              <button
                type="button"
                onClick={() => void detectSongTempo()}
                disabled={tempoState.busy}
                className={`${TOOL_BUTTON} ${IDLE_BUTTON} disabled:opacity-40`}
                aria-label="Find the tempo from the song"
                title={tempoState.note ?? 'Find the tempo and first beat from the song'}
              >
                {tempoState.busy ? <Loader2 size={14} className="animate-spin" /> : <WandSparkles size={14} className={tempoState.note ? 'text-violet-300' : ''} />}
              </button>
            </div>
          ) : (
            <label className="flex items-center gap-1 pl-1 text-[10px] font-semibold text-zinc-500" title="Frames per second, for timecode and frame snapping">
              <select
                aria-label="Frames per second"
                value={fps}
                onChange={(e) => edit((prev) => ({ ...prev, fps: Number(e.target.value) }))}
                className="rounded-md border border-zinc-700/60 bg-zinc-900 px-1 py-0.5 text-[11px] text-zinc-200 outline-none focus:border-blue-500"
              >
                {FRAME_RATES.map((rate) => <option key={rate} value={rate}>{rate} fps</option>)}
              </select>
            </label>
          )}
          <div className="w-px h-5 bg-zinc-700/60 mx-0.5"></div>
          <button
            className={`${TOOL_BUTTON} ${IDLE_BUTTON} disabled:opacity-30 disabled:cursor-not-allowed`}
            aria-label="Duplicate clip"
            title="Duplicate (Ctrl+D)"
            disabled={!tl.selectedElementId}
            onClick={() => tl.selectedElementId && duplicateElement(tl.selectedElementId)}
          >
            <Copy size={15} />
          </button>
          <button
            className={`${TOOL_BUTTON} ${IDLE_BUTTON} disabled:opacity-30 disabled:cursor-not-allowed`}
            aria-label="Split clip at the playhead"
            title="Split at the playhead (S)"
            disabled={!tl.selectedElementId}
            onClick={() => tl.selectedElementId && splitElement(tl.selectedElementId)}
          >
            <Scissors size={15} className="-scale-x-100" />
          </button>
          <button
            className={`${TOOL_BUTTON} text-zinc-400 hover:text-red-400 hover:bg-red-900/20 disabled:opacity-30 disabled:cursor-not-allowed`}
            aria-label="Delete clip"
            title="Delete (Del)"
            disabled={!tl.selectedElementId}
            onClick={() => tl.selectedElementId && removeElement(tl.selectedElementId)}
          >
            <Trash2 size={15} />
          </button>
        </div>

        {/* Transport Group */}
        <div className="flex items-center gap-1 bg-zinc-800/60 rounded-xl border border-zinc-700/40 px-1.5 py-1">
          <button className={`${TOOL_BUTTON} ${IDLE_BUTTON}`} aria-label="Go to start" onClick={seekToStart}>
            <SkipBack size={14} />
          </button>
          <button
            className={`${TOOL_BUTTON} text-zinc-300 hover:text-white hover:bg-zinc-700/60`}
            aria-label={tl.isPlaying ? 'Pause' : 'Play'}
            title="Play/Pause (Space)"
            onClick={togglePlay}
          >
            {tl.isPlaying ? <Pause size={18} /> : <Play size={18} className="fill-current" />}
          </button>
          <button className={`${TOOL_BUTTON} ${IDLE_BUTTON}`} aria-label="Go to end" onClick={() => seek(tl.totalDuration)}>
            <SkipForward size={14} />
          </button>
          <div className="w-px h-5 bg-zinc-700/60 mx-0.5"></div>
          <button
            className={`${TOOL_BUTTON} text-zinc-400 hover:text-yellow-400 hover:bg-yellow-900/20`}
            aria-label={`Add a ${MARKER_NAMES[kindToAdd].toLowerCase()} marker`}
            title={`Add a ${MARKER_NAMES[kindToAdd].toLowerCase()} marker at the playhead (M)`}
            onClick={() => edit((prev) => addMarker(prev, prev.currentTime, kindToAdd))}
          >
            <Bookmark size={14} />
          </button>
          <select
            aria-label="Marker type"
            value={kindToAdd}
            onChange={(e) => setMarkerKind(e.target.value as TimelineMarkerKind)}
            className="rounded-md border border-zinc-700/60 bg-zinc-900 px-1 py-0.5 text-[10px] text-zinc-300 outline-none focus:border-yellow-500"
          >
            {MARKER_KINDS.map((kind) => <option key={kind} value={kind}>{MARKER_NAMES[kind]}</option>)}
          </select>
          <button
            className={`${TOOL_BUTTON} ${IDLE_BUTTON} disabled:opacity-30 disabled:cursor-not-allowed`}
            aria-label="Previous marker"
            title="Previous marker ([)"
            disabled={markers.length === 0}
            onClick={() => jumpToMarker(-1)}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            className={`${TOOL_BUTTON} ${IDLE_BUTTON} disabled:opacity-30 disabled:cursor-not-allowed`}
            aria-label="Next marker"
            title="Next marker (])"
            disabled={markers.length === 0}
            onClick={() => jumpToMarker(1)}
          >
            <ChevronRight size={14} />
          </button>
          {/* Every marker, in time order: scenes of a film, chapters of a lesson. Picking one goes there. */}
          <select
            aria-label="Go to a marker"
            value=""
            disabled={markers.length === 0}
            onChange={(e) => {
              const marker = sortedMarkers.find((m) => m.id === e.target.value);
              if (marker) seek(marker.time);
            }}
            className="max-w-28 rounded-md border border-zinc-700/60 bg-zinc-900 px-1 py-0.5 text-[10px] text-zinc-300 outline-none focus:border-yellow-500 disabled:opacity-40"
          >
            <option value="">{markers.length ? `Markers (${markers.length})` : 'No markers'}</option>
            {sortedMarkers.map((m) => <option key={m.id} value={m.id}>{clock(m.time)}  {m.label}</option>)}
          </select>
        </div>

        {/* Zoom Group */}
        <div className="flex items-center gap-1 bg-zinc-800/60 rounded-xl border border-zinc-700/40 px-1.5 py-1">
          <button onClick={zoomOut} className={`${TOOL_BUTTON} text-zinc-500 hover:text-white hover:bg-zinc-700/60`} aria-label="Zoom out">
            <ZoomOut size={15} />
          </button>
          {/* On a log scale, so the slider is as useful for a two-hour film as for a 15-second ad. */}
          <input aria-label="Zoom timeline" type="range" min={Math.log10(MIN_ZOOM)} max={Math.log10(MAX_ZOOM)} step="0.01"
            value={Math.log10(tl.zoomLevel)}
            onChange={(e) => setTl((prev) => ({ ...prev, zoomLevel: Math.round(10 ** Number(e.target.value) * 1000) / 1000 }))}
            className="w-20 h-1 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
          <button onClick={zoomIn} className={`${TOOL_BUTTON} text-zinc-500 hover:text-white hover:bg-zinc-700/60`} aria-label="Zoom in">
            <ZoomIn size={15} />
          </button>
          <button onClick={zoomToFit} className={`${TOOL_BUTTON} text-zinc-500 hover:text-white hover:bg-zinc-700/60`} aria-label="Zoom to fit" title="Fit the whole timeline in view">
            <Maximize2 size={14} />
          </button>
          <span className="text-[10px] text-zinc-600 font-mono w-12">{tl.zoomLevel >= 10 ? Math.round(tl.zoomLevel) : tl.zoomLevel.toFixed(1)}px/s</span>
        </div>
      </div>

      {/* Tracks Viewer */}
      <div className="flex-1 relative flex flex-col overflow-hidden bg-[#18181b]/30">

        {/* Ruler, with markers and the runtime limit — synced with the tracks' horizontal scroll */}
        <div
          className="h-8 w-full border-b border-zinc-800/50 relative shrink-0 overflow-hidden cursor-col-resize"
          style={{ paddingLeft: HEADER_WIDTH }}
        >
          <div
            ref={rulerContentRef}
            className="flex relative h-full"
            style={{ width: timelineContentWidth, minWidth: '100%' }}
            onMouseDown={handleScrubMouseDown}
          >
            {(gridMode === 'timecode' || !bpm) && rulerTicks.map((tick) => (
              <div
                key={tick}
                className="absolute bottom-0 flex flex-col items-start text-[10px] text-zinc-600 font-bold font-mono"
                style={{ left: tick * tl.zoomLevel }}
              >
                <span className="pl-0.5">{gridMode === 'timecode' ? formatTimecode(tick, fps) : `${tick}s`}</span>
                <div className="w-px h-1.5 bg-zinc-700"></div>
              </div>
            ))}
            {beatLines.filter((line) => line.bar).map((line) => (
              <div key={`bar-${line.time}`} className="pointer-events-none absolute bottom-0 flex flex-col items-start" style={{ left: line.time * tl.zoomLevel }}>
                {barLabelGap >= 28 && <span className="pl-0.5 font-mono text-[10px] font-bold text-violet-400/80">{line.number}</span>}
                <div className="h-2 w-px bg-violet-500/60" />
              </div>
            ))}
            {tl.runtimeLimit ? (
              <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-red-500" style={{ left: tl.runtimeLimit * tl.zoomLevel }}>
                <span className="absolute left-1 top-0 whitespace-nowrap text-[9px] font-bold text-red-400">{tl.runtimeLimit}s limit</span>
              </div>
            ) : null}
            {markersInView.map((marker) => (
              <div
                key={marker.id}
                className="group absolute top-0 z-30"
                style={{ left: marker.time * tl.zoomLevel }}
                onMouseDown={(e) => {
                  if (e.button !== 0 || editingMarkerId === marker.id) return;
                  e.stopPropagation();
                  e.preventDefault();
                  const origin = marker.time;
                  trackDrag(
                    e, tl.zoomLevel, beginEdit,
                    (dx) => {
                      const time = tl.snapEnabled ? snapToGrid(tl, origin + dx, snapPoints(tl), snapThreshold) : origin + dx;
                      edit((prev) => updateMarker(prev, marker.id, { time }), { record: false });
                    },
                    (_dx, _me, moved) => { if (!moved) seek(marker.time); },
                  );
                }}
                onDoubleClick={(e) => { e.stopPropagation(); setEditingMarkerId(marker.id); }}
                title={`${marker.label} · ${formatTime(marker.time)} — drag to move, double-click to rename`}
              >
                {editingMarkerId === marker.id ? (
                  <input
                    autoFocus
                    aria-label="Marker name"
                    defaultValue={marker.label}
                    onMouseDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') setEditingMarkerId(null);
                    }}
                    onBlur={(e) => {
                      const label = e.currentTarget.value.trim();
                      if (label && label !== marker.label) edit((prev) => updateMarker(prev, marker.id, { label }));
                      setEditingMarkerId(null);
                    }}
                    className="h-4 w-24 rounded-sm border border-zinc-600 bg-zinc-900 px-1 text-[10px] text-white outline-none"
                  />
                ) : (
                  <span className={`flex h-4 cursor-grab items-center gap-0.5 whitespace-nowrap rounded-r-sm pl-1 pr-1 text-[9px] font-bold ${MARKER_COLORS[marker.kind]}`}>
                    {marker.label}
                    <button
                      type="button"
                      aria-label={`Remove marker ${marker.label}`}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); edit((prev) => removeMarker(prev, marker.id)); }}
                      className="hidden rounded-sm hover:bg-black/20 group-hover:block"
                    >
                      <X size={9} />
                    </button>
                  </span>
                )}
              </div>
            ))}
            {/* Current playhead indicator on ruler — uses transform for performance */}
            <div
              ref={rulerPlayheadRef}
              className="absolute top-0 h-full w-px bg-red-500/60 z-20 pointer-events-none"
              style={{ transform: `translateX(${playheadLeft}px)` }}
            >
              <div className="w-2 h-2 bg-red-500 rounded-full -mt-0.5 -ml-0.5"></div>
            </div>
          </div>
        </div>

        {/* Tracks List — scroll container with synced scroll, wheel, and pan support */}
        <div
          ref={tracksScrollRef}
          className="flex-1 overflow-auto scrollbar-visible flex"
          onScroll={handleTracksScroll}
          onWheel={handleTracksWheel}
          onMouseDown={(e) => {
            if (e.button === 1) {
              e.preventDefault();
              handlePanStart(e, true);
            }
            if (e.button === 0 && tl.activeTool === 'hand' && e.target === e.currentTarget) {
              handlePanStart(e, false);
            }
          }}
        >

          {/* Track names and switches — fixed column */}
          <div className="shrink-0 border-r border-zinc-800 bg-[#121214] flex flex-col sticky left-0 z-40" style={{ width: HEADER_WIDTH }}>
            {tl.tracks.map((track) => {
              const Icon = TRACK_ICON_MAP[track.type] || Video;
              const isAudio = track.type === 'audio';
              const selected = tl.selectedTrackId === track.id;
              return (
                <div
                  key={track.id}
                  className={`h-16 w-full flex flex-col justify-center gap-1 border-b border-zinc-800/50 px-2 ${selected ? 'bg-zinc-800/50' : ''}`}
                  onClick={() => setTl((prev) => ({ ...prev, selectedTrackId: track.id }))}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 rounded bg-zinc-800 px-1 font-mono text-[9px] font-bold text-zinc-400">{codes[track.id]}</span>
                    <Icon size={12} className={`shrink-0 ${TRACK_COLOR_MAP[track.type] || 'text-zinc-400'}`} />
                    <span className="truncate text-[11px] font-semibold text-zinc-300" title={track.label}>{track.label}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); edit((prev) => toggleTrackFlag(prev, track.id, 'muted')); }}
                      className={`${TRACK_TOGGLE} ${track.muted ? 'bg-red-900/50 text-red-400' : 'bg-zinc-800 text-zinc-500 hover:text-zinc-200'}`}
                      title={isAudio ? (track.muted ? 'Unmute' : 'Mute') : (track.muted ? 'Show' : 'Hide')}
                      aria-label={`${isAudio ? (track.muted ? 'Unmute' : 'Mute') : (track.muted ? 'Show' : 'Hide')} ${track.label}`}
                      aria-pressed={track.muted}
                    >
                      {isAudio ? (track.muted ? <VolumeX size={11} /> : <Volume2 size={11} />) : (track.muted ? <EyeOff size={11} /> : <Eye size={11} />)}
                    </button>
                    {isAudio && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); edit((prev) => toggleTrackFlag(prev, track.id, 'solo')); }}
                        className={`${TRACK_TOGGLE} text-[9px] font-black ${track.solo ? 'bg-amber-500 text-amber-950' : 'bg-zinc-800 text-zinc-500 hover:text-zinc-200'}`}
                        title={track.solo ? 'Stop soloing' : 'Solo: hear only soloed tracks'}
                        aria-label={`Solo ${track.label}`}
                        aria-pressed={track.solo}
                      >
                        S
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); edit((prev) => toggleTrackFlag(prev, track.id, 'locked')); }}
                      className={`${TRACK_TOGGLE} ${track.locked ? 'bg-yellow-900/50 text-yellow-400' : 'bg-zinc-800 text-zinc-500 hover:text-zinc-200'}`}
                      title={track.locked ? 'Unlock' : 'Lock: its clips cannot be moved, cut, trimmed or removed; new clips can still be added'}
                      aria-label={`${track.locked ? 'Unlock' : 'Lock'} ${track.label}`}
                      aria-pressed={track.locked}
                    >
                      {track.locked ? <Lock size={11} /> : <Unlock size={11} />}
                    </button>
                    {track.elements.length === 0 && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); edit((prev) => removeTrack(prev, track.id)); }}
                        className={`${TRACK_TOGGLE} ml-auto bg-zinc-800 text-zinc-500 hover:bg-red-900/40 hover:text-red-300`}
                        title="Remove this empty track"
                        aria-label={`Remove ${track.label}`}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {/* Add a track of a chosen type */}
            {addingTrack ? (
              <div className="grid grid-cols-2 gap-1 border-b border-zinc-800/50 p-1.5">
                {NEW_TRACK_TYPES.map(({ type, label }) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => { edit((prev) => addTrack(prev, type)); setAddingTrack(false); }}
                    className="rounded bg-zinc-800 px-1 py-1 text-[10px] font-semibold text-zinc-300 hover:bg-zinc-700 hover:text-white"
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                className="h-9 w-full flex items-center justify-center gap-1 text-[11px] text-zinc-600 hover:text-zinc-300 hover:bg-zinc-900/50 transition-colors border-b border-zinc-800/50"
                aria-label="Add track"
                title="Add a track"
                onClick={() => setAddingTrack(true)}
              >
                <Plus size={13} /> Track
              </button>
            )}
          </div>

          {/* Track Content Timeline items — click empty area or drag to seek */}
          <div
            ref={timelineContentRef}
            className="flex-1 relative"
            style={{ minWidth: Math.max(800, timelineContentWidth) }}
            onMouseDown={handleScrubMouseDown}
          >
            {/* Beat grid, marker lines and the time past the runtime limit, behind the clips */}
            <div className="pointer-events-none absolute inset-0 z-0">
              {beatLines.map((line) => (
                <div key={line.time} className={`absolute top-0 bottom-0 w-px ${line.bar ? 'bg-violet-500/20' : 'bg-violet-500/8'}`} style={{ left: line.time * tl.zoomLevel }} />
              ))}
              {markersInView.map((marker) => (
                <div key={marker.id} className={`absolute top-0 bottom-0 w-px ${MARKER_LINES[marker.kind]}`} style={{ left: marker.time * tl.zoomLevel }} />
              ))}
              {tl.runtimeLimit ? (
                <div className="absolute top-0 bottom-0 right-0 border-l border-red-500/70 bg-red-500/5" style={{ left: tl.runtimeLimit * tl.zoomLevel }} />
              ) : null}
            </div>

            {tl.tracks.map((track) => (
              <div
                key={track.id}
                data-track-id={track.id}
                className={`h-16 border-b border-zinc-800/50 relative ${track.locked ? 'bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(250,204,21,0.04)_6px_12px)]' : ''}`}
                onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('bg-blue-900/10'); }}
                onDragLeave={(e) => { e.currentTarget.classList.remove('bg-blue-900/10'); }}
                onDrop={(e) => { e.currentTarget.classList.remove('bg-blue-900/10'); handleTimelineDrop(e, track.id); }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    seek(clientXToTime(e.clientX));
                    setTl((prev) => ({ ...prev, selectedTrackId: track.id, selectedElementId: null }));
                  }
                }}
              >
                {clipsInWindow(track.elements, viewWindow).map((el) => {
                  const left = el.startTime * tl.zoomLevel;
                  const width = el.duration * tl.zoomLevel;
                  // Narrow clips (a long film zoomed out) are drawn plainly: no filmstrip or waveform to load.
                  const detail = showsDetail(width);
                  const isSelected = tl.selectedElementId === el.id;
                  const dimmed = track.muted;
                  const frozen = track.locked || el.locked;
                  return (
                    <div
                      key={el.id}
                      className={`absolute top-1 z-10 h-12 rounded border transition-colors flex items-center px-2 overflow-hidden ${
                        tl.activeTool === 'razor' ? 'cursor-crosshair' : tl.activeTool === 'hand' ? 'cursor-grab' : frozen ? 'cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        isSelected
                          ? 'bg-blue-600/30 border-blue-500 ring-1 ring-blue-400'
                          : 'bg-zinc-800 border-zinc-700 hover:border-zinc-500'
                      } ${dimmed ? 'opacity-40' : ''}`}
                      style={{ left, width: Math.max(tl.zoomLevel >= 10 ? 20 : 3, width) }}
                      onClick={(e) => {
                        e.stopPropagation();
                        // Razor tool: cut the clip where it was clicked.
                        if (tl.activeTool === 'razor') {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const splitTime = el.startTime + ((e.clientX - rect.left) / rect.width) * el.duration;
                          splitElement(el.id, splitTime);
                          return;
                        }
                        setTl((prev) => ({ ...prev, selectedElementId: el.id, selectedTrackId: track.id }));
                      }}
                      onMouseDown={(e) => {
                        if (e.button !== 0 || tl.activeTool !== 'select') return;
                        if ((e.target as HTMLElement).closest('[data-trim-handle]')) return;
                        e.stopPropagation();
                        e.preventDefault();
                        setTl((prev) => ({ ...prev, selectedElementId: el.id, selectedTrackId: track.id }));
                        if (isFrozen(tl, el.id)) return;

                        // Moves from where everything was when the drag began, so nothing drifts.
                        const base = tl;
                        const points = snapPoints(tl, linkedIds(tl, el.id));
                        const placeAt = (dx: number) => {
                          const start = Math.max(0, el.startTime + dx);
                          return tl.snapEnabled ? snapClipToGrid(tl, start, el.duration, points, snapThreshold) : start;
                        };
                        trackDrag(
                          e, tl.zoomLevel, beginEdit,
                          (dx) => edit((prev) => ({ ...prev, tracks: moveClip(base, el.id, placeAt(dx)).tracks }), { record: false }),
                          (dx, me, moved) => {
                            if (!moved) return;
                            // Dropped: onto another track when it takes the clip, overwriting what it lands on with ripple off.
                            const dropped = moveClip(base, el.id, placeAt(dx), { toTrackId: trackIdAt(me.clientY), drop: true });
                            edit((prev) => ({ ...prev, tracks: dropped.tracks, selectedTrackId: dropped.selectedTrackId }), { record: false });
                          },
                        );
                      }}
                    >
                      {/* Trim handle left: moves the clip's start and its in-point in the source together */}
                      {width > 24 && !frozen && (
                        <div
                          data-trim-handle="left"
                          className="absolute left-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-white/20 z-10 rounded-l"
                          draggable={false}
                          title="Drag to trim; hold Alt to trim this clip without its linked clips"
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            const base = tl;
                            const alone = e.altKey;
                            const points = snapPoints(tl, alone ? el.id : linkedIds(tl, el.id));
                            trackDrag(e, tl.zoomLevel, beginEdit, (dx) => {
                              const edge = tl.snapEnabled ? snapToGrid(tl, el.startTime + dx, points, snapThreshold) : el.startTime + dx;
                              edit((prev) => ({ ...prev, tracks: trimClip(base, el.id, 'start', edge - el.startTime, { alone }).tracks }), { record: false });
                            });
                          }}
                        />
                      )}
                      {/* Visualizations (Background) */}
                      {detail && el.assetType === 'audio' && (
                        <TimelineMicroWaveform url={el.assetUrl} duration={el.duration} />
                      )}
                      {detail && el.assetType === 'video' && (
                        <VideoTimelineFilmstrip
                          url={el.assetUrl}
                          duration={el.duration}
                          trimStart={el.trimStart}
                          sourceDuration={el.sourceDuration}
                        />
                      )}
                      {detail && el.assetType === 'image' && (
                        <Image
                          src={el.assetUrl}
                          alt={el.assetName}
                          fill
                          unoptimized
                          className="object-cover pointer-events-none rounded opacity-60"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      )}
                      {/* Fade ramps */}
                      {el.fadeIn > 0 && (
                        <div className="pointer-events-none absolute left-0 top-0 bottom-0 z-10 bg-linear-to-r from-black/60 to-transparent" style={{ width: el.fadeIn * tl.zoomLevel }} />
                      )}
                      {el.fadeOut > 0 && (
                        <div className="pointer-events-none absolute right-0 top-0 bottom-0 z-10 bg-linear-to-l from-black/60 to-transparent" style={{ width: el.fadeOut * tl.zoomLevel }} />
                      )}

                      {/* Clip content (Foreground Text) */}
                      <div className="flex-1 min-w-0 flex items-center gap-1 truncate text-[10px] font-bold text-white relative z-20 drop-shadow-md">
                        {el.linkId && <Link2 size={10} className="shrink-0 text-sky-300" aria-label="Linked" />}
                        {el.locked && <Lock size={10} className="shrink-0 text-yellow-400" aria-label="Locked" />}
                        <span className="truncate">{el.assetType === 'text' ? (el.textContent || el.assetName) : el.assetName}</span>
                      </div>
                      {/* Trim handle right: the clip ends no later than its source does */}
                      {width > 24 && !frozen && (
                        <div
                          data-trim-handle="right"
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-white/20 z-10 rounded-r"
                          draggable={false}
                          title="Drag to trim; hold Alt to trim this clip without its linked clips"
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            const base = tl;
                            const alone = e.altKey;
                            const end = el.startTime + el.duration;
                            const points = snapPoints(tl, alone ? el.id : linkedIds(tl, el.id));
                            trackDrag(e, tl.zoomLevel, beginEdit, (dx) => {
                              const edge = tl.snapEnabled ? snapToGrid(tl, end + dx, points, snapThreshold) : end + dx;
                              edit((prev) => ({ ...prev, tracks: trimClip(base, el.id, 'end', edge - end, { alone }).tracks }), { record: false });
                            });
                          }}
                        />
                      )}
                      {/* Remove button on selected */}
                      {isSelected && !frozen && (
                        <button
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => { e.stopPropagation(); removeElement(el.id); }}
                          className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 flex items-center justify-center hover:bg-red-500 z-30"
                          aria-label="Remove clip"
                        >
                          <X size={10} className="text-white" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Playhead Marker — uses transform + direct DOM for 60fps scrub */}
            <div
              ref={playheadRef}
              className="absolute top-0 bottom-0 w-px bg-white z-30 cursor-col-resize"
              style={{ transform: `translateX(${playheadLeft}px)` }}
              onMouseDown={handlePlayheadMouseDown}
            >
              <div className="absolute -top-3 -left-1.5 w-3.5 h-4 bg-white rounded-xs shadow-md">
                <div className="w-0.5 h-2 bg-black/30 mx-auto mt-1"></div>
              </div>
            </div>

          </div>

        </div>

      </div>
    </footer>
  );
}
