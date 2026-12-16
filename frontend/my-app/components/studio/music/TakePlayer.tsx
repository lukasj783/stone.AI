"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

/** Picture and sound this far apart are brought together with a jump, less by playing the picture a little faster or slower. */
const JUMP_SECONDS = 0.5;

interface TakePlayerProps {
  videoUrl: string;
  posterUrl: string | null;
  songUrl: string;
  /** Where the shot is in the song. */
  start: number;
  end: number;
}

/** Plays a shot's clip with its own part of the real song, to check the lips and the rhythm. */
export function TakePlayer({ videoUrl, posterUrl, songUrl, start, end }: TakePlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const songRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    const tick = () => {
      const video = videoRef.current;
      const song = songRef.current;
      if (video && song) {
        const isOver = video.currentTime >= end - start || video.ended;
        if (isOver) {
          song.pause();
          video.pause();
          video.currentTime = 0;
          setIsPlaying(false);
          return;
        }
        // The picture follows the sound: a jump in the sound would be heard. Never during a jump, or it would never end.
        const behind = song.currentTime - start - video.currentTime;
        if (!video.seeking && !song.seeking) {
          if (Math.abs(behind) > JUMP_SECONDS) video.currentTime = Math.max(0, song.currentTime - start);
          else video.playbackRate = Math.min(1.25, Math.max(0.75, 1 + behind * 2));
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, start, end]);

  async function toggle() {
    const video = videoRef.current;
    const song = songRef.current;
    if (!video || !song) return;
    if (isPlaying) {
      video.pause();
      song.pause();
      setIsPlaying(false);
      return;
    }
    setProblem(null);
    song.currentTime = start + video.currentTime;
    try {
      await Promise.all([video.play(), song.play()]);
      setIsPlaying(true);
    } catch {
      video.pause();
      song.pause();
      setProblem("This clip couldn't be played.");
    }
  }

  return (
    <div>
      <button type="button" onClick={() => void toggle()} aria-label={isPlaying ? 'Pause the clip' : 'Play the clip with the song'} className="group relative block aspect-video w-full overflow-hidden rounded-lg bg-black">
        {/* Silent: the clip only has the voice it was made from. */}
        <video ref={videoRef} src={videoUrl} poster={posterUrl ?? undefined} muted playsInline preload="metadata" className="h-full w-full object-contain" />
        <span className={`absolute inset-0 flex items-center justify-center transition-opacity ${isPlaying ? 'opacity-0 group-hover:opacity-100' : ''}`}>
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/70 text-white">
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
          </span>
        </span>
      </button>
      <audio ref={songRef} src={songUrl} preload="auto" className="hidden" />
      {problem && <p role="alert" className="mt-2 text-xs text-red-300">{problem}</p>}
    </div>
  );
}
