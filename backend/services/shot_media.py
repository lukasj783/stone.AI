"""Cutting what a shot's model listens to or copies: the voice, and the dance video."""

import io
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

from services.song_audio import _run_ffmpeg

VOICE_RATE = 44100
VIDEO_FORMATS = "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm"
TIMEOUT_SECONDS = 300


class ShotMediaError(ValueError):
    """The file can't be used; the message is safe to show."""


def voice_clip(song: bytes, start: float, seconds: float) -> bytes:
    """``seconds`` of the song from ``start`` as a mono WAV, with silence after its end.

    WAV and not MP3: an MP3 starts with a few silent milliseconds, which would put the lips late.
    """
    samples = _run_ffmpeg(song, [
        "-af", f"atrim=start={start:.3f}:duration={seconds:.3f},asetpts=PTS-STARTPTS,apad=whole_dur={seconds:.3f}",
        "-ac", "1", "-ar", str(VOICE_RATE), "-f", "s16le",
    ])
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as clip:
        clip.setnchannels(1)
        clip.setsampwidth(2)
        clip.setframerate(VOICE_RATE)
        clip.writeframes(samples)
    return buffer.getvalue()


def _tool(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise RuntimeError(f"{name} isn't installed on the backend, so videos can't be read. Install ffmpeg and restart the API.")
    return path


def video_seconds(content: bytes) -> float:
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "video"
        source.write_bytes(content)
        result = subprocess.run(
            [
                _tool("ffprobe"), "-v", "error", "-format_whitelist", VIDEO_FORMATS, "-select_streams", "v:0",
                "-show_entries", "stream=codec_type:format=duration", "-of", "csv=p=0", str(source),
            ],
            capture_output=True, text=True, timeout=TIMEOUT_SECONDS, check=False,
        )
    lines = result.stdout.split()
    try:
        # "video" first, so a file with sound only isn't taken for a video.
        seconds = float(lines[1]) if result.returncode == 0 and lines and lines[0].startswith("video") else 0.0
    except (ValueError, IndexError):
        seconds = 0.0
    if seconds <= 0:
        raise ShotMediaError("The video couldn't be read. Use an MP4, MOV or WebM file.")
    return seconds


def dance_clip(video: bytes, offset: float, seconds: float, length: float) -> bytes:
    """``seconds`` of a dance video from ``offset``, silent; a video that is too short is repeated."""
    with tempfile.TemporaryDirectory() as folder:
        source, target = Path(folder) / "video", Path(folder) / "clip.mp4"
        source.write_bytes(video)
        repeat = ["-stream_loop", "-1"] if offset + seconds > length else []
        result = subprocess.run(
            [
                _tool("ffmpeg"), "-v", "error", "-nostdin", "-format_whitelist", VIDEO_FORMATS, *repeat,
                "-ss", f"{offset:.3f}", "-i", str(source), "-t", f"{seconds:.3f}", "-map", "0:v:0", "-an",
                "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(target),
            ],
            capture_output=True, timeout=TIMEOUT_SECONDS, check=False,
        )
        if result.returncode != 0 or not target.exists():
            raise ShotMediaError("The dance video couldn't be cut. Upload it again as an MP4 file.")
        return target.read_bytes()
