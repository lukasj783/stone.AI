"use client";
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import {
  BrainCircuit,
  Brush,
  Camera,
  House,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  RefreshCw,
  Scaling,
  Sparkles,
  Type,
  UserRound,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { shouldPlayClip, type GuideExampleMedia, type GuideIcon } from '@/lib/workspace/tool-guides';

/** The icon for each guide, used on tabs, cards, strips and Home. */
export const GUIDE_ICONS: Record<GuideIcon, LucideIcon> = {
  home: House,
  create: Sparkles,
  edit: Brush,
  chat: MessageSquare,
  'face-swap': RefreshCw,
  'multiple-angle': Camera,
  upscale: Scaling,
  character: UserRound,
  train: BrainCircuit,
  'text-to-video': Type,
  'image-to-video': ImageIcon,
  'elements-to-video': Layers,
  'video-to-video': Video,
};

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/**
 * A guide's example in a 16:9 box: its picture, its looping clip over the picture
 * while the clip can play, or the tool's icon when there is no example yet.
 * The picture stays underneath, so a slow, broken or paused clip never leaves a blank box.
 */
export default function GuideExample({
  example,
  icon,
  active,
  allowClip = true,
  sizes,
  className,
}: {
  example?: GuideExampleMedia;
  icon: GuideIcon;
  /** Whatever holds the example is showing (an open tab card, a strip on screen). */
  active: boolean;
  /** False for small thumbnails, which only ever show the picture. */
  allowClip?: boolean;
  /** The `sizes` hint for the picture, e.g. "320px". */
  sizes: string;
  className?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const clip = allowClip ? example?.clip : undefined;
  const [inView, setInView] = useState(false);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  // On the server, assume reduced motion so nothing starts before the browser can say.
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => true);

  useEffect(() => {
    const box = boxRef.current;
    if (!clip || !box) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.25 });
    observer.observe(box);
    return () => observer.disconnect();
  }, [clip]);

  const play = shouldPlayClip({ hasClip: Boolean(clip), active, inView, reducedMotion, failed });
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // A pause while play() is starting rejects with AbortError: that is not a broken clip.
    if (play) video.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setFailed(true);
    });
    else video.pause();
  }, [play]);

  const Icon = GUIDE_ICONS[icon];

  return (
    <div ref={boxRef} className={cn('relative aspect-video overflow-hidden bg-zinc-900', className)}>
      {example ? (
        <Image src={example.after} alt="" fill sizes={sizes} className="object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-linear-to-br from-zinc-800 via-zinc-900 to-zinc-950">
          <Icon size={28} className="text-zinc-500" aria-hidden />
        </div>
      )}
      {clip && example && (
        <video
          ref={videoRef}
          src={clip}
          poster={example.after}
          muted
          loop
          playsInline
          preload="none"
          aria-hidden
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => setFailed(true)}
          className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-300', playing && !failed ? 'opacity-100' : 'opacity-0')}
        />
      )}
    </div>
  );
}
