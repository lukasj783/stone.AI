"""Where a music video cuts: shot times worked out from the song's beat.

The times are never left to a language model. Every section is cut on its own beats, in steps
of whole bars or half bars, with shorter shots where the song is louder. The planner then only
says what each of these shots shows (see services/music_video_planner.py).

Shots cover the whole song without gaps, so a shot is defined by where it starts: it ends
where the next one begins. Sections follow the same rule (services/song_sections.py).
"""

import math
import uuid
from collections.abc import Mapping, Sequence
from typing import Any

from services.duration_budget import MAX_CLIP_SECONDS
from services.song_sections import section_energy

# Typical shot length in a section of average loudness.
PACING_SECONDS = {"calm": 6.0, "balanced": 4.0, "fast": 2.8}
DEFAULT_PACING = "balanced"
# The quietest section gets shots this many times longer, the loudest this many times shorter.
QUIET_FACTOR = 1.4
LOUD_FACTOR = 0.6
BEATS_PER_SHOT = (2, 4, 8, 16, 32)
MIN_CUT_SECONDS = 1.5
MAX_CUT_SECONDS = 12.0
MAX_SHOTS = 160
# Limits for a shot the user cuts; the longest is the longest clip the video model makes.
MIN_SHOT_SECONDS = 0.5
MAX_SHOT_SECONDS = float(MAX_CLIP_SECONDS)


def new_shot_id() -> str:
    return uuid.uuid4().hex[:12]


def with_ends(shots: Sequence[Mapping[str, Any]], duration: float) -> list[dict[str, Any]]:
    """The shots in order, the first at 0 and each ending where the next one starts."""
    ordered = [dict(shot) for shot in sorted(shots, key=lambda shot: float(shot["start"]))]
    if ordered:
        ordered[0]["start"] = 0.0
    for index, shot in enumerate(ordered):
        shot["start"] = round(float(shot["start"]), 3)
        shot["end"] = round(float(ordered[index + 1]["start"]) if index + 1 < len(ordered) else duration, 3)
    return ordered


def _cuts_on_beats(start: float, end: float, wanted: float, beats: Sequence[float], downbeats: Sequence[float]) -> list[float]:
    """Cut times inside a section, every so many beats counted from its first bar line."""
    inside = [beat for beat in beats if start - 0.05 <= beat < end]
    if len(inside) < 4:
        return []
    gaps = sorted(later - earlier for earlier, later in zip(inside, inside[1:], strict=False))
    beat = gaps[len(gaps) // 2]
    if beat <= 0:
        return []
    steps = [step for step in BEATS_PER_SHOT if MIN_CUT_SECONDS <= step * beat <= MAX_CUT_SECONDS]
    if not steps:
        return []
    step = min(steps, key=lambda count: abs(math.log(count * beat / wanted)))
    first_bar = next((bar for bar in downbeats if start - 0.05 <= bar < end), inside[0])
    anchor = min(range(len(inside)), key=lambda index: abs(inside[index] - first_bar))
    return [inside[index] for index in range(anchor % step, len(inside), step)]


def _cuts_evenly(start: float, end: float, wanted: float) -> list[float]:
    count = max(1, round((end - start) / wanted))
    return [start + (end - start) * index / count for index in range(count)]


def _section_starts(section: Mapping[str, Any], wanted: float, song: Mapping[str, Any]) -> list[float]:
    """Where the shots of one section start; the first is always the section's own start."""
    start, end = float(section["start"]), float(section["end"])
    cuts = _cuts_on_beats(start, end, wanted, song["beats"], song["downbeats"]) or _cuts_evenly(start, end, wanted)
    starts = [start]
    for cut in cuts:
        if cut - starts[-1] >= MIN_CUT_SECONDS and end - cut >= MIN_CUT_SECONDS:
            starts.append(cut)
    # Where beats are missing, a stretch can be longer than any clip.
    whole: list[float] = []
    for cut, following in zip(starts, [*starts[1:], end], strict=True):
        pieces = math.ceil((following - cut) / MAX_SHOT_SECONDS - 1e-6) or 1
        whole.extend(cut + (following - cut) * piece / pieces for piece in range(pieces))
    return whole


def cut_song(song: Mapping[str, Any], pacing: str) -> list[dict[str, Any]]:
    """Empty shots ``{id, start, end}`` covering the whole song, cut to its sections and beat."""
    sections = song["sections"]
    if not sections:
        raise ValueError("The song has no sections to plan shots for yet.")
    energies = [section_energy(song["energy"], section["start"], section["end"]) for section in sections]
    quietest, loudest = min(energies), max(energies)
    spread = loudest - quietest

    def wanted(energy: float) -> float:
        # Songs that are equally loud throughout get the pacing's plain length everywhere.
        loudness = (energy - quietest) / spread if spread >= 0.05 else 0.5
        return PACING_SECONDS[pacing] * (QUIET_FACTOR + (LOUD_FACTOR - QUIET_FACTOR) * loudness)

    stretch = 1.0
    while True:
        starts = [
            start for section, energy in zip(sections, energies, strict=True)
            for start in _section_starts(section, wanted(energy) * stretch, song)
        ]
        if len(starts) <= MAX_SHOTS or stretch > 8:
            break
        stretch *= 1.3
    return with_ends([{"id": new_shot_id(), "start": start} for start in starts], float(song["duration"]))


def check_shot_times(shots: Sequence[Mapping[str, Any]], duration: float) -> list[dict[str, Any]]:
    """The user's shots with their ends worked out; refuses ones no clip can be made for."""
    if not shots:
        raise ValueError("The plan needs at least one shot.")
    if len({shot["id"] for shot in shots}) != len(shots):
        raise ValueError("Two shots have the same id. Reload the page, then edit.")
    ordered = with_ends(shots, duration)
    for number, shot in enumerate(ordered, start=1):
        length = shot["end"] - shot["start"]
        if length < MIN_SHOT_SECONDS - 1e-6:
            raise ValueError(f"Shot {number} would be shorter than half a second.")
        if length > MAX_SHOT_SECONDS + 1e-6:
            raise ValueError(
                f"Shot {number} would be {length:.1f} seconds long. The video model makes clips of up to "
                f"{MAX_SHOT_SECONDS:.0f} seconds."
            )
    return ordered
