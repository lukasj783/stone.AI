import React, { useRef, useEffect } from 'react';
import type { TimelineElement } from '@/lib/types/layers.types';
import { seekMedia } from './mediaUtils';

/**
 * A video clip in the timeline preview, kept in step with the playhead. `volume` and `opacity`
 * (0 to 1) come from the mix: the clip's own settings, its fades and its track.
 */
export function DynamicVideoPlayer({
  element,
  isPlaying,
  currentTime,
  volume,
  opacity,
  zIndex,
}: {
  element: TimelineElement;
  isPlaying: boolean;
  currentTime: number;
  volume: number;
  opacity: number;
  zIndex?: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const targetTime = (currentTime - element.startTime) * element.speed + element.trimStart;

    if (isPlaying) {
      if (Math.abs(video.currentTime - targetTime) > 0.2) {
        seekMedia(video, targetTime);
      }
      if (video.paused) {
        video.play().catch(() => {});
      }
    } else {
      video.pause();
      if (Math.abs(video.currentTime - targetTime) > 0.05) {
        seekMedia(video, targetTime);
      }
    }
  }, [currentTime, isPlaying, element]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.playbackRate = element.speed;
  }, [volume, element.speed]);

  return (
    <video
      ref={videoRef}
      src={element.assetUrl}
      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      style={{ opacity, zIndex }}
      preload="auto"
      muted={volume === 0}
      playsInline
    />
  );
}
