/**
 * Cutting audio and video in the browser with ffmpeg.wasm. One ffmpeg instance is loaded on
 * first use and shared; its jobs run one at a time, since it has a single file system.
 */

import type { FFmpeg } from '@ffmpeg/ffmpeg';

const CORE_URL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';

let loading: Promise<FFmpeg> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getFFmpeg(): Promise<FFmpeg> {
  loading ??= (async () => {
    const [{ FFmpeg }, { toBlobURL }] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/util')]);
    const ffmpeg = new FFmpeg();
    await ffmpeg.load({
      coreURL: await toBlobURL(`${CORE_URL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${CORE_URL}/ffmpeg-core.wasm`, 'application/wasm'),
    });
    return ffmpeg;
  })().catch((error: unknown) => {
    loading = null; // let the next cut try again
    throw error;
  });
  return loading;
}

/** Runs `job` after every job before it has finished. */
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

const extension = (name: string, fallback: string) => /\.[a-z0-9]{1,5}$/i.exec(name)?.[0].toLowerCase() ?? fallback;
const baseName = (name: string) => name.replace(/\.[a-z0-9]{1,5}$/i, '');
const fixed = (value: number) => value.toFixed(2);

/**
 * `seconds` of `file` from `start`, as a new file named after the original. Audio comes back as
 * MP3 (WAV if the MP3 encoder fails); video as MP4, copied without re-encoding when it can be,
 * which starts the cut on the nearest keyframe, else re-encoded.
 */
export function trimMedia(file: File, kind: 'video' | 'audio', start: number, seconds: number): Promise<File> {
  return serial(async () => {
    const ffmpeg = await getFFmpeg();
    const { fetchFile } = await import('@ffmpeg/util');
    const input = `in${extension(file.name, kind === 'video' ? '.mp4' : '.mp3')}`;
    await ffmpeg.writeFile(input, await fetchFile(file));
    const cut = ['-ss', fixed(start), '-i', input, '-t', fixed(seconds)];

    const attempts: { output: string; type: string; args: string[] }[] = kind === 'audio'
      ? [
          { output: 'out.mp3', type: 'audio/mpeg', args: [...cut, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', 'out.mp3'] },
          { output: 'out.wav', type: 'audio/wav', args: [...cut, '-vn', '-c:a', 'pcm_s16le', 'out.wav'] },
        ]
      : [
          { output: 'out.mp4', type: 'video/mp4', args: [...cut, '-c', 'copy', '-avoid_negative_ts', 'make_zero', 'out.mp4'] },
          { output: 'out.mp4', type: 'video/mp4', args: [...cut, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', 'out.mp4'] },
        ];

    try {
      for (const { output, type, args } of attempts) {
        const code = await ffmpeg.exec(['-y', ...args]);
        if (code !== 0) continue;
        const data = await ffmpeg.readFile(output);
        if (typeof data === 'string' || data.byteLength === 0) continue;
        const name = `${baseName(file.name)} (trimmed)${extension(output, '')}`;
        return new File([new Uint8Array(data)], name, { type });
      }
      throw new Error(`Could not trim ${file.name}.`);
    } finally {
      for (const path of [input, 'out.mp3', 'out.wav', 'out.mp4']) {
        await ffmpeg.deleteFile(path).catch(() => undefined);
      }
    }
  });
}
