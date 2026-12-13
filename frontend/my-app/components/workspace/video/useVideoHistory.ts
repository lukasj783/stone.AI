"use client";

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { clipFromHistoryRow, type ClipInfo, type VideoGenerationRow } from '@/lib/workspace/video-clips';

/** How many saved clips a Video tool shows. */
const HISTORY_LIMIT = 12;

type DescribeModel = Parameters<typeof clipFromHistoryRow>[1];

/**
 * A Video tool's clips: its saved generations from Supabase, newest first, plus any the page
 * adds with `setClips` (a clip made while the history loads is kept, not replaced).
 * `describeModel` must be stable, such as a module-level function.
 */
export function useVideoHistory(generationType: 'text-to-video' | 'image-to-video', describeModel: DescribeModel) {
  const [clips, setClips] = useState<ClipInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error: queryError } = await supabase
          .from('video_generations')
          .select('id, model, prompt, result_video_url, created_at, aspect_ratio, duration, resolution')
          .eq('generation_type', generationType)
          .order('created_at', { ascending: false })
          .limit(HISTORY_LIMIT);
        if (queryError) throw queryError;
        if (cancelled) return;
        const saved = ((data ?? []) as VideoGenerationRow[])
          .map((row) => clipFromHistoryRow(row, describeModel))
          .filter((clip): clip is ClipInfo => clip !== null);
        setClips((current) => [...current, ...saved.filter((clip) => !current.some((made) => made.url === clip.url))]);
      } catch (caught) {
        // Supabase errors are plain objects with a message, not Error instances.
        const message = (caught as { message?: string } | null)?.message;
        console.error(`Failed to load ${generationType} history:`, message || JSON.stringify(caught) || caught);
        if (!cancelled) {
          setError(`Unable to load your recent ${generationType} clips. Apply the updated SQL if the generation_type column is missing.`);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [generationType, describeModel]);

  return { clips, setClips, loading, error };
}
