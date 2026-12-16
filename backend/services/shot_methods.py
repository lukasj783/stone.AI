"""How each shot of a music video becomes a clip: which model makes it, from what, for how much.

* ``lip_sync``: the shot's frame sings the song's separated vocals (HappyWan Talking Avatar).
* ``dance``: the person in the frame does the moves of an uploaded dance video (HappyWan
  Motion Control).
* ``animate``: the frame is brought to life from its description (HappyWan Image to Video).

One model family makes every clip, so they look alike side by side. Parameters and prices are
from https://wavespeed.ai/docs (December 2026).
"""

import math
from collections.abc import Mapping, Sequence
from typing import Any

from services.music_video_planner import sung_in

METHODS = ("lip_sync", "dance", "animate")
MODELS = {
    "lip_sync": "alibaba/happywan/talking-avatar",
    "dance": "alibaba/happywan/motion-control",
    "animate": "alibaba/happywan/image-to-video",
}
RESOLUTIONS = ("480p", "720p", "1080p")
# US dollars per started second.
PRICES = {
    "lip_sync": {"480p": 0.0475, "720p": 0.095, "1080p": 0.19},
    "dance": {"480p": 0.095, "720p": 0.19, "1080p": 0.38},
    "animate": {"480p": 0.0475, "720p": 0.095, "1080p": 0.19},
}
MIN_CLIP_SECONDS = 2
MAX_CLIP_SECONDS = 45
# The face is too small, or not in the picture at all, for anyone to see the lips.
NO_VISIBLE_LIPS = frozenset({"extreme wide shot", "wide shot", "insert shot", "point-of-view shot"})
# The shortest prompt limit of the three models.
MAX_PROMPT_CHARS = 5000

KEEP = "Keep the faces, hair, clothes and place exactly as in the picture."
NO_TEXT = "No text, captions, logos or watermarks."


def clip_seconds(shot: Mapping[str, Any]) -> int:
    """Whole seconds to render so the clip fills the shot; the rest is trimmed on the timeline."""
    return min(MAX_CLIP_SECONDS, max(MIN_CLIP_SECONDS, math.ceil(shot["end"] - shot["start"] - 0.01)))


def default_method(shot: Mapping[str, Any], lyric_lines: Sequence[Mapping[str, Any]], *, has_dance_video: bool) -> str:
    if shot["type"] == "dance":
        return "dance" if has_dance_video else "animate"
    if shot["type"] != "performance" or not shot["characters"] or shot["shot_size"] in NO_VISIBLE_LIPS:
        return "animate"
    # Without timed lyrics nobody knows when it's sung, so the plan's "performance" is trusted.
    has_times = any(line["start"] is not None for line in lyric_lines)
    return "lip_sync" if not has_times or sung_in(shot, lyric_lines) else "animate"


def dance_offset(start: float, seconds: float, video_seconds: float) -> float:
    """Where in the dance video a shot's moves begin.

    A video as long as the song was probably danced to it, so the same moment is used. A shorter
    one runs on from shot to shot and begins again when it is over.
    """
    if video_seconds >= start + seconds:
        return round(start, 3)
    spare = video_seconds - seconds
    return round(start % spare, 3) if spare > 0.1 else 0.0


def shot_prompt(method: str, shot: Mapping[str, Any], look: str, bpm: float | None) -> str:
    description = shot["description"]
    camera = "The camera doesn't move." if shot["camera_motion"] == "static" else f"Camera: {shot['camera_motion']}."
    if method == "lip_sync":
        singer = shot["characters"][0] if shot["characters"] else "The artist"
        action = f"{singer} sings the words of the recording with feeling, like in a music video. {camera}"
    elif method == "dance":
        # The dance video leads the camera as well.
        action = "The person in the first picture does the dance of the reference video, in the place shown in that picture."
    elif shot["type"] == "dance":
        beat = f" at {round(bpm)} beats per minute" if bpm else ""
        action = f"Energetic dancing on the beat{beat}. {camera}"
    else:
        action = f"Natural, believable movement. {camera}"
    parts = [description, action, f"Look: {look}" if look else "", KEEP, NO_TEXT]
    return "\n".join(part for part in parts if part)[:MAX_PROMPT_CHARS]


def request_for(
    method: str, *, frame_url: str, prompt: str, seconds: int, resolution: str, media_url: str | None = None,
) -> tuple[str, dict[str, Any]]:
    """The WaveSpeed model and its parameters. ``media_url`` is the voice or the dance clip."""
    common = {"prompt": prompt, "resolution": resolution}
    if method == "lip_sync":
        return MODELS[method], {**common, "image": frame_url, "audio": media_url}
    if method == "dance":
        # False keeps the dance clip's own sound, and that clip has none: the song is added later.
        return MODELS[method], {**common, "video": media_url, "reference_images": [frame_url], "generate_audio": False}
    return MODELS[method], {**common, "image": frame_url, "duration": seconds, "generate_audio": False}
