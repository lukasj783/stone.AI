/**
 * Reading how loud a file is over time, in the browser, to choose where to cut it.
 */

import { ENERGY_FRAME_SECONDS } from './smart-trim';

/**
 * The loudness (RMS over all channels) of each `frameSeconds` of the file's sound, or null when
 * the browser cannot decode it, such as a video with no sound track.
 */
export async function audioEnergy(file: Blob, frameSeconds = ENERGY_FRAME_SECONDS): Promise<number[] | null> {
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  const context = new AudioCtx();
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    const frameLength = Math.max(1, Math.round(buffer.sampleRate * frameSeconds));
    const frames = Math.ceil(buffer.length / frameLength);
    const sums = new Float64Array(frames);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < samples.length; i += 1) sums[Math.floor(i / frameLength)] += samples[i] * samples[i];
    }
    const energy: number[] = [];
    for (let frame = 0; frame < frames; frame += 1) {
      const count = Math.min(frameLength, buffer.length - frame * frameLength) * buffer.numberOfChannels;
      energy.push(Math.sqrt(sums[frame] / Math.max(1, count)));
    }
    return energy;
  } catch {
    return null;
  } finally {
    void context.close();
  }
}
