import React, { useRef, useEffect } from 'react';
import type { TimelineElement } from '@/lib/types/layers.types';
import { seekMedia } from './mediaUtils';

/**
 * An audio clip in the timeline preview, kept in step with the playhead. `volume` (0 to 1)
 * comes from the mix: the clip's own volume, its fades, its track's mute and solo, and music
 * lowered under speech.
 */
export function DynamicAudioPlayer({
  element,
  isPlaying,
  currentTime,
  volume,
}: {
  element: TimelineElement;
  isPlaying: boolean;
  currentTime: number;
  volume: number;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const targetTime = (currentTime - element.startTime) * element.speed + element.trimStart;

    if (isPlaying) {
      if (Math.abs(audio.currentTime - targetTime) > 0.2) {
        seekMedia(audio, targetTime);
      }
      if (audio.paused) {
        audio.play().catch(() => {});
      }
    } else {
      audio.pause();
      if (Math.abs(audio.currentTime - targetTime) > 0.05) {
        seekMedia(audio, targetTime);
      }
    }
  }, [currentTime, isPlaying, element]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.playbackRate = element.speed;
  }, [volume, element.speed]);

  return (
    <audio
      ref={audioRef}
      src={element.assetUrl}
      preload="auto"
      muted={volume === 0}
      className="hidden"
    />
  );
}
