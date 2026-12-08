/**
 * Choosing which part of a long audio or video file to keep when it must be cut to a set length.
 */

/** Seconds of audio each loudness value covers. */
export const ENERGY_FRAME_SECONDS = 0.05;

/** How far the start may move to land on a pause instead of mid-word, in seconds. */
const SNAP_SECONDS = 0.5;

/** Below this average loudness the file counts as silent, and the cut starts at the beginning. */
const SILENCE = 1e-4;

/** Windows with this much less sound than the best one count as just as good. */
const TIE_FRACTION = 0.01;

/**
 * Where a `targetSeconds` cut should start: the stretch with the most sound in it (speech,
 * music, action), moved to the quietest moment within half a second so it starts on a pause.
 * `energy` holds one loudness value per `frameSeconds`. Silent or unreadable audio starts at 0.
 */
export function bestWindowStart(energy: readonly number[], frameSeconds: number, targetSeconds: number): number {
  const frames = energy.length;
  const width = Math.max(1, Math.round(targetSeconds / frameSeconds));
  if (width >= frames) return 0;

  const prefix = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i += 1) prefix[i + 1] = prefix[i] + energy[i];

  let best = 0;
  let bestScore = -Infinity;
  for (let start = 0; start + width <= frames; start += 1) {
    const score = prefix[start + width] - prefix[start];
    if (score > bestScore + 1e-12) {
      bestScore = score;
      best = start;
    }
  }
  if (bestScore / width < SILENCE) return 0;

  // When a run of windows all hold about the same sound (a short loud part inside a longer cut;
  // within 1%, so background hiss does not decide), take the middle one, so the sound sits in
  // the middle with some lead-in either side.
  const tie = bestScore * (1 - TIE_FRACTION);
  let runStart = best;
  let runEnd = best;
  while (runStart > 0 && prefix[runStart - 1 + width] - prefix[runStart - 1] >= tie) runStart -= 1;
  while (runEnd + 1 + width <= frames && prefix[runEnd + 1 + width] - prefix[runEnd + 1] >= tie) runEnd += 1;
  best = Math.round((runStart + runEnd) / 2);

  // Start on the quietest frame nearby; on a tie, the one closest to the loudest window.
  const reach = Math.round(SNAP_SECONDS / frameSeconds);
  let snapped = best;
  for (let start = Math.max(0, best - reach); start <= Math.min(frames - width, best + reach); start += 1) {
    const quieter = energy[start] < energy[snapped] - 1e-12;
    const asQuietButCloser = Math.abs(energy[start] - energy[snapped]) <= 1e-12 && Math.abs(start - best) < Math.abs(snapped - best);
    if (quieter || asQuietButCloser) snapped = start;
  }
  return Math.round(snapped * frameSeconds * 100) / 100;
}
