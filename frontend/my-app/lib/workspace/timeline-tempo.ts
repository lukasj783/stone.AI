/**
 * Finding a song's tempo and first beat from its samples, for the timeline's beat grid.
 *
 * The loudness envelope is taken in short hops; rises in loudness (onsets) mark beats. The
 * tempo is the beat period at which the onsets repeat most strongly (autocorrelation), folded
 * into 70–180 BPM, and the first beat is where onsets line up best with that period.
 */

/** Seconds per analysis hop: about 86 hops a second. */
const HOP_SECONDS = 512 / 44100;
const MIN_DETECT_BPM = 60;
const MAX_DETECT_BPM = 200;
const LOW_FOLD = 70;
const HIGH_FOLD = 180;

export interface TempoEstimate {
  bpm: number;
  /** Where the first beat falls, in seconds from the start of the samples. */
  offset: number;
}

/** Loudness rises per hop, from mono samples. */
export function onsetEnvelope(samples: Float32Array, sampleRate: number): Float32Array {
  const hop = Math.max(1, Math.round(HOP_SECONDS * sampleRate));
  const hops = Math.floor(samples.length / hop);
  const energy = new Float32Array(hops);
  for (let h = 0; h < hops; h++) {
    let sum = 0;
    for (let i = h * hop; i < (h + 1) * hop; i++) sum += samples[i] * samples[i];
    energy[h] = Math.sqrt(sum / hop);
  }
  const onsets = new Float32Array(hops);
  for (let h = 1; h < hops; h++) onsets[h] = Math.max(0, energy[h] - energy[h - 1]);
  return onsets;
}

/** The song's tempo and first beat, or null when it has no steady beat to find. */
export function detectTempo(samples: Float32Array, sampleRate: number): TempoEstimate | null {
  const onsets = onsetEnvelope(samples, sampleRate);
  const hopSeconds = Math.max(1, Math.round(HOP_SECONDS * sampleRate)) / sampleRate;
  const minLag = Math.floor(60 / MAX_DETECT_BPM / hopSeconds);
  const maxLag = Math.ceil(60 / MIN_DETECT_BPM / hopSeconds);
  if (onsets.length < maxLag * 4) return null;

  let mean = 0;
  for (const value of onsets) mean += value;
  mean /= onsets.length;
  if (mean <= 0) return null;

  // Score every beat period by how well the onsets line up with themselves shifted by it.
  let bestLag = 0;
  let bestScore = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0;
    for (let i = lag; i < onsets.length; i++) score += (onsets[i] - mean) * (onsets[i - lag] - mean);
    score /= onsets.length - lag;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (bestLag === 0) return null;

  // Refine to a fraction of a hop from the neighbouring scores.
  const scoreAt = (lag: number) => {
    let score = 0;
    for (let i = lag; i < onsets.length; i++) score += (onsets[i] - mean) * (onsets[i - lag] - mean);
    return score / (onsets.length - lag);
  };
  const before = scoreAt(bestLag - 1);
  const after = scoreAt(bestLag + 1);
  const curve = before - 2 * bestScore + after;
  const lag = curve < 0 ? bestLag + (0.5 * (before - after)) / curve : bestLag;

  let bpm = 60 / (lag * hopSeconds);
  while (bpm < LOW_FOLD) bpm *= 2;
  while (bpm > HIGH_FOLD) bpm /= 2;
  bpm = Math.round(bpm * 10) / 10;

  // The first beat: the phase within one period where the onsets add up most.
  const period = 60 / bpm / hopSeconds;
  let bestPhase = 0;
  let bestSum = -1;
  for (let phase = 0; phase < Math.ceil(period); phase++) {
    let sum = 0;
    for (let t = phase; t < onsets.length; t += period) sum += onsets[Math.round(t)] ?? 0;
    if (sum > bestSum) {
      bestSum = sum;
      bestPhase = phase;
    }
  }
  return { bpm, offset: Math.round(bestPhase * hopSeconds * 1000) / 1000 };
}
