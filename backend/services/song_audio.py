"""Reading a song's samples: its length, waveform, loudness and (as a fallback) its tempo.

ffmpeg decodes the file; everything after that is plain numpy on mono samples, so it can be
tested without a real song.
"""

import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from numpy.typing import NDArray

SAMPLE_RATE = 22050
MIN_SONG_SECONDS = 10
# The vocal isolator and the lip-sync models stop at 10 minutes.
MAX_SONG_SECONDS = 600
PEAK_COUNT = 1200
FFMPEG_TIMEOUT_SECONDS = 180
# Supabase's default limit per stored file is 50 MB.
MAX_STORED_BYTES = 45 * 1024 * 1024
STORED_AS_IS = {"mp3": "audio/mpeg", "wav": "audio/wav"}
# Only real audio containers: a playlist format could make ffmpeg open other files or URLs.
AUDIO_FORMATS = "mp3,wav,w64,aiff,flac,ogg,aac,mov,mp4,m4a,matroska,webm,asf"

Samples = NDArray[np.float32]


class SongAudioError(ValueError):
    """The file can't be used as a song; the message is safe to show."""


@dataclass(frozen=True)
class Tempo:
    bpm: float
    # Seconds from the start of the song to a beat.
    offset: float


def _run_ffmpeg(content: bytes, output_args: list[str]) -> bytes:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg isn't installed on the backend, so songs can't be read. Install it and restart the API.")
    # A real file, not a pipe: m4a files often keep their index at the end.
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "song"
        source.write_bytes(content)
        result = subprocess.run(
            [
                ffmpeg, "-v", "error", "-nostdin", "-format_whitelist", AUDIO_FORMATS,
                "-i", str(source), "-vn", "-map", "0:a:0", *output_args, "pipe:1",
            ],
            capture_output=True, timeout=FFMPEG_TIMEOUT_SECONDS, check=False,
        )
    if result.returncode != 0 or not result.stdout:
        raise SongAudioError("That file couldn't be read as audio. Use an MP3, WAV, M4A, FLAC or OGG file.")
    return result.stdout


def decode_song(content: bytes) -> Samples:
    """The song as mono samples at ``SAMPLE_RATE``; refuses files that are too short or too long."""
    raw = _run_ffmpeg(content, ["-t", str(MAX_SONG_SECONDS + 2), "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le"])
    samples = np.frombuffer(raw, dtype="<f4").astype(np.float32)
    seconds = len(samples) / SAMPLE_RATE
    if seconds < MIN_SONG_SECONDS:
        raise SongAudioError(f"The song is too short: it needs at least {MIN_SONG_SECONDS} seconds.")
    if seconds > MAX_SONG_SECONDS + 1:
        raise SongAudioError(f"The song is too long: the limit is {MAX_SONG_SECONDS // 60} minutes.")
    return samples


def for_storage(content: bytes, extension: str) -> tuple[bytes, str, str]:
    """``(bytes, extension, content type)`` to store: MP3 and normal WAV files stay as they are.

    Other formats become a 320 kbps MP3, which every model in the pipeline accepts.
    """
    ext = extension.lower().lstrip(".")
    if ext in STORED_AS_IS and len(content) <= MAX_STORED_BYTES:
        return content, ext, STORED_AS_IS[ext]
    return _run_ffmpeg(content, ["-b:a", "320k", "-f", "mp3"]), "mp3", STORED_AS_IS["mp3"]


def for_listening(content: bytes) -> bytes:
    """A small mono MP3 for a model that only needs to hear the song: 5 MB for 10 minutes."""
    return _run_ffmpeg(content, ["-ac", "1", "-b:a", "64k", "-f", "mp3"])


def waveform_peaks(samples: Samples, count: int = PEAK_COUNT) -> list[float]:
    """The loudest sample in each of ``count`` slices, scaled so the loudest of all is 1."""
    if len(samples) == 0:
        return []
    edges = np.linspace(0, len(samples), min(count, len(samples)) + 1).astype(int)
    peaks = np.maximum.reduceat(np.abs(samples), edges[:-1])
    top = float(peaks.max())
    return [round(float(peak) / top, 3) for peak in peaks] if top > 0 else [0.0] * len(peaks)


def energy_per_second(samples: Samples, sample_rate: int = SAMPLE_RATE) -> list[float]:
    """Loudness of each second, 0 to 1, where 1 is as loud as the song's loudest parts."""
    seconds = len(samples) // sample_rate
    if seconds == 0:
        return []
    frames = samples[: seconds * sample_rate].reshape(seconds, sample_rate)
    loudness = np.sqrt(np.mean(frames.astype(np.float64) ** 2, axis=1))
    top = float(np.percentile(loudness, 95))
    if top <= 0:
        return [0.0] * seconds
    return [round(float(value), 3) for value in np.clip(loudness / top, 0, 1)]


def detect_tempo(samples: Samples, sample_rate: int = SAMPLE_RATE) -> Tempo | None:
    """Tempo and first beat from loudness rises, or None when there is no steady beat.

    The same method as the timeline's ``detectTempo`` (lib/workspace/timeline-tempo.ts). It is
    only used when the structure model gives no answer.
    """
    hop = max(1, round(512 / 44100 * sample_rate))
    hops = len(samples) // hop
    hop_seconds = hop / sample_rate
    shortest, longest = int(60 / 200 / hop_seconds), int(np.ceil(60 / 60 / hop_seconds))
    if hops < longest * 4:
        return None
    loudness = np.sqrt(np.mean(samples[: hops * hop].reshape(hops, hop).astype(np.float64) ** 2, axis=1))
    onsets = np.concatenate([[0.0], np.maximum(0.0, np.diff(loudness))])
    if onsets.mean() <= 1e-9:
        return None
    centred = onsets - onsets.mean()

    scores = {lag: float(np.mean(centred[lag:] * centred[:-lag])) for lag in range(shortest - 1, longest + 2)}
    best = max(range(shortest, longest + 1), key=lambda lag: scores[lag])
    if scores[best] <= 0:
        return None
    # A fraction of a hop, from how the neighbouring lags score.
    before, after = scores[best - 1], scores[best + 1]
    curve = before - 2 * scores[best] + after
    lag = best + 0.5 * (before - after) / curve if curve < 0 else float(best)
    bpm = 60 / (lag * hop_seconds)
    while bpm < 70:
        bpm *= 2
    while bpm > 180:
        bpm /= 2
    bpm = round(bpm, 1)

    period = 60 / bpm / hop_seconds
    phase = max(
        range(int(np.ceil(period))),
        key=lambda start: float(onsets[np.arange(start, hops - 1, period).round().astype(int)].sum()),
    )
    return Tempo(bpm=bpm, offset=round(phase * hop_seconds, 3))
