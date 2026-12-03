"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceOption } from '@/lib/api/audio';

export interface VoicePreviewPlayer {
  /** The voice whose sample is playing. */
  playingId: string | null;
  /** Plays the voice's sample, or stops it when it is already playing. */
  toggle: (voice: VoiceOption) => void;
  stop: () => void;
}

/** Plays voice samples one at a time; starting one stops the last. */
export function useVoicePreview(onError?: (message: string) => void): VoicePreviewPlayer {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentRef = useRef<string | null>(null);
  const onErrorRef = useRef(onError);
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => { onErrorRef.current = onError; });

  const stop = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    currentRef.current = null;
    setPlayingId(null);
  }, []);

  const toggle = useCallback((voice: VoiceOption) => {
    const wasPlaying = currentRef.current === voice.voice_id;
    stop();
    if (wasPlaying || !voice.preview_url) return;
    const audio = new Audio(voice.preview_url);
    const fail = (message: string) => {
      if (audioRef.current !== audio) return;
      stop();
      onErrorRef.current?.(message);
    };
    audio.onended = () => { if (audioRef.current === audio) stop(); };
    audio.onerror = () => fail(`The sample of ${voice.name} could not be loaded.`);
    audioRef.current = audio;
    currentRef.current = voice.voice_id;
    setPlayingId(voice.voice_id);
    void audio.play().catch(() => fail('The browser blocked audio playback. Click the page, then try again.'));
  }, [stop]);

  useEffect(() => () => { audioRef.current?.pause(); }, []);

  return { playingId, toggle, stop };
}
