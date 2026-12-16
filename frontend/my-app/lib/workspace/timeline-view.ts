/**
 * Showing long timelines: only the clips in view are drawn, clips too small to show detail are
 * drawn plainly, zoom to fit, and moving between markers. A feature film has a thousand or more
 * shots; drawing a filmstrip for each would stall the page.
 */

import type { TimelineElement, TimelineMarker } from '../types/layers.types';

/** Clips narrower than this, in pixels, are drawn without a filmstrip or waveform. */
export const DETAIL_PIXELS = 48;
/** How far past each edge of the view, in pixels, clips are still drawn, so scrolling shows no gaps. */
export const VIEW_MARGIN = 600;

/** Zoom limits, in pixels per second. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 1000;

export interface TimeWindow {
  start: number;
  end: number;
}

/** The stretch of time, in seconds, that a scroll position and width show, with a margin each side. */
export function visibleWindow(scrollLeft: number, width: number, zoomLevel: number, margin = VIEW_MARGIN): TimeWindow {
  return {
    start: Math.max(0, (scrollLeft - margin) / zoomLevel),
    end: (scrollLeft + width + margin) / zoomLevel,
  };
}

/** Whether a stretch from `start` lasting `duration` overlaps the window. */
export function inWindow(start: number, duration: number, window: TimeWindow): boolean {
  return start + duration >= window.start && start <= window.end;
}

/** The clips that overlap the window. */
export function clipsInWindow<T extends Pick<TimelineElement, 'startTime' | 'duration'>>(clips: readonly T[], window: TimeWindow): T[] {
  return clips.filter((el) => inWindow(el.startTime, el.duration, window));
}

/** Whether a clip this many pixels wide gets its filmstrip or waveform. */
export function showsDetail(widthPixels: number): boolean {
  return widthPixels >= DETAIL_PIXELS;
}

/** The zoom at which `length` seconds fill `width` pixels, within the zoom limits. */
export function fitZoom(length: number, width: number): number {
  if (!(length > 0) || !(width > 0)) return 40;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.floor((width / length) * 1000) / 1000));
}

/** The time of the next marker after `time` (or the one before, going back), or null at the end. */
export function adjacentMarker(markers: readonly TimelineMarker[], time: number, direction: 1 | -1): number | null {
  const times = markers.map((m) => m.time).sort((a, b) => a - b);
  // A little slack, so standing on a marker moves on to the next one.
  const found = direction > 0 ? times.find((t) => t > time + 0.01) : [...times].reverse().find((t) => t < time - 0.01);
  return found ?? null;
}
