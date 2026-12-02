import type { AudioOverview } from '@/lib/api/audio';

/** A speaker the script needs a voice for. `id` is the character id, or "narrator". */
export interface VoiceGap {
  id: string;
  name: string;
}

export interface CastReadiness {
  /** True when every voice the script needs is set, so all scenes can be generated at once. */
  ready: boolean;
  /** Voices the script needs: speaking characters, the narrator when it has lines, unmatched speakers. */
  needed: number;
  voiced: number;
  /** Speaking characters (and the narrator) with no voice yet, in cast order. */
  missing: VoiceGap[];
  /** Names that speak in the script but have no character profile, so they can't get a voice yet. */
  unmatched: string[];
}

export const NARRATOR_GAP_ID = 'narrator';

/**
 * Whether "Generate speech for all scenes at once" may start. Only voices the script uses count: characters
 * with no lines never block, and the narrator counts only when it has lines to read.
 */
export function castReadiness(
  overview: Pick<AudioOverview, 'cast' | 'narrator_voice_id' | 'narrator_line_count' | 'unmatched_speakers'>,
): CastReadiness {
  const speaking = overview.cast.filter((member) => member.line_count > 0);
  const missing: VoiceGap[] = speaking
    .filter((member) => !member.voice_id)
    .map((member) => ({ id: member.character_id, name: member.name }));
  const needsNarrator = overview.narrator_line_count > 0;
  if (needsNarrator && !overview.narrator_voice_id) missing.push({ id: NARRATOR_GAP_ID, name: 'Narrator' });
  const unmatched = overview.unmatched_speakers;
  const needed = speaking.length + (needsNarrator ? 1 : 0) + unmatched.length;
  return {
    ready: missing.length === 0 && unmatched.length === 0,
    needed,
    voiced: needed - missing.length - unmatched.length,
    missing,
    unmatched,
  };
}
