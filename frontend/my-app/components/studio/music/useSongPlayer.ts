"use client";

import { useCallback, useEffect, useRef, useState } from 'react';

export interface SongPlayer {
  /** Put on an <audio> element. */
  audioRef: React.RefObject<HTMLAudioElement | null>;
  time: number;
  isPlaying: boolean;
  toggle: () => void;
  seek: (time: number) => void;
}

/**
 * Plays the song and reports the time on every frame while it plays.
 *
 * `url` may change between versions of the same song (full mix, vocals only): playback then
 * carries on from the same place.
 */
export function useSongPlayer(url: string, onError: (message: string) => void): SongPlayer {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timeRef = useRef(0);
  const [time, setTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const seek = useCallback((next: number) => {
    const audio = audioRef.current;
    timeRef.current = Math.max(0, next);
    setTime(timeRef.current);
    if (audio) audio.currentTime = timeRef.current;
  }, []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch((reason: unknown) => {
        // Pausing or changing the source before playback began is not a failure.
        if (!(reason instanceof DOMException && reason.name === 'AbortError')) onError("The song couldn't be played.");
      });
    } else {
      audio.pause();
    }
  }, [onError]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const wasPlaying = !audio.paused;
    audio.src = url;
    audio.currentTime = timeRef.current;
    if (wasPlaying) void audio.play().catch(() => undefined);

    let frame = 0;
    const tick = () => {
      timeRef.current = audio.currentTime;
      setTime(audio.currentTime);
      frame = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      cancelAnimationFrame(frame);
      setIsPlaying(true);
      frame = requestAnimationFrame(tick);
    };
    const onPause = () => {
      cancelAnimationFrame(frame);
      setIsPlaying(false);
    };
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    if (wasPlaying) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
    };
  }, [url]);

  return { audioRef, time, isPlaying, toggle, seek };
}
