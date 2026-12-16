"""The song's parts: reading the structure model's answer and keeping sections tidy.

Sections always cover the whole song, in order and without gaps, so every moment of the
video belongs to exactly one part of the song. That means a section is defined by where it
starts: it ends where the next one begins.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

SECTION_LABELS = (
    "intro", "verse", "pre-chorus", "chorus", "bridge", "instrumental", "solo", "break", "outro", "part",
)
MIN_SECTION_SECONDS = 1.0
# "start" and "end" from the model are the quiet edges of the file; longer ones are real parts.
MAX_EDGE_SECONDS = 8.0
MODEL_LABELS = {"inst": "instrumental", "start": "intro", "end": "outro"}
BEATS_PER_BAR = 4
FALLBACK_BARS = 8


@dataclass(frozen=True)
class SongStructure:
    bpm: float
    beats: list[float]
    downbeats: list[float]
    segments: list[dict[str, Any]]


def _times(value: Any) -> list[float]:
    if not isinstance(value, list):
        return []
    return sorted(round(float(time), 3) for time in value if isinstance(time, int | float) and time >= 0)


def _steady_bpm(reported: float, beats: Sequence[float]) -> float:
    """The model rounds its BPM to a whole number; its beats give the decimals."""
    if len(beats) < 16:
        return reported
    gaps = sorted(later - earlier for earlier, later in zip(beats, beats[1:], strict=False))
    typical = gaps[len(gaps) // 2]
    # Leave out gaps where the model missed or doubled a beat.
    steady = [gap for gap in gaps if abs(gap - typical) <= typical * 0.2]
    if sum(steady) <= 0:
        return reported
    measured = 60 * len(steady) / sum(steady)
    return round(measured, 1) if abs(measured - reported) <= reported * 0.03 else reported


def parse_structure(payload: Any) -> SongStructure:
    """Read the all-in-one structure model's JSON: bpm, beats, downbeats and labelled segments."""
    if not isinstance(payload, Mapping):
        raise ValueError("The structure model returned no song data")
    segments = [
        dict(segment) for segment in payload.get("segments") or []
        if isinstance(segment, Mapping)
        and isinstance(segment.get("start"), int | float) and isinstance(segment.get("end"), int | float)
    ]
    bpm = payload.get("bpm")
    if not segments or not isinstance(bpm, int | float) or bpm <= 0:
        raise ValueError("The structure model found no sections in this song")
    beats = _times(payload.get("beats"))
    return SongStructure(
        bpm=_steady_bpm(float(bpm), beats), beats=beats, downbeats=_times(payload.get("downbeats")), segments=segments,
    )


def new_section_id() -> str:
    return uuid.uuid4().hex[:12]


def tidy_sections(sections: Iterable[Mapping[str, Any]], duration: float) -> list[dict[str, Any]]:
    """Sections in order, covering 0 to ``duration`` without gaps; slivers join their neighbour."""
    ordered = sorted(
        (section for section in sections if 0 <= float(section["start"]) < duration),
        key=lambda section: float(section["start"]),
    )
    tidy: list[dict[str, Any]] = []
    for section in ordered:
        start = round(float(section["start"]), 3)
        entry = {"id": section.get("id") or new_section_id(), "label": section["label"], "start": start}
        if tidy and start - tidy[-1]["start"] < MIN_SECTION_SECONDS:
            # The section before this one is a sliver: this one takes its place.
            entry["start"] = tidy.pop()["start"]
        tidy.append(entry)
    if not tidy:
        return []
    if len(tidy) > 1 and duration - tidy[-1]["start"] < MIN_SECTION_SECONDS:
        tidy.pop()
    tidy[0]["start"] = 0.0
    for index, section in enumerate(tidy):
        section["end"] = tidy[index + 1]["start"] if index + 1 < len(tidy) else round(duration, 3)
    return tidy


def sections_from_structure(structure: SongStructure, duration: float) -> list[dict[str, Any]]:
    segments = []
    for segment in structure.segments:
        label = str(segment.get("label") or "").strip().lower()
        if label in {"start", "end"} and float(segment["end"]) - float(segment["start"]) < MAX_EDGE_SECONDS:
            continue  # the neighbouring section stretches over it
        label = MODEL_LABELS.get(label, label)
        segments.append({"label": label if label in SECTION_LABELS else "part", "start": segment["start"]})
    return tidy_sections(segments, duration)


def even_sections(bpm: float | None, offset: float, duration: float) -> list[dict[str, Any]]:
    """Plain 8-bar parts for when the structure couldn't be found; the user names them."""
    length = FALLBACK_BARS * BEATS_PER_BAR * 60 / bpm if bpm else 15.0
    starts = [0.0]
    start = offset + length
    while start < duration - length / 2:
        starts.append(start)
        start += length
    return tidy_sections([{"label": "part", "start": start} for start in starts], duration)


def check_user_sections(sections: Sequence[Mapping[str, Any]], duration: float) -> list[dict[str, Any]]:
    for section in sections:
        if section["label"] not in SECTION_LABELS:
            raise ValueError(f"Unknown section type '{section['label']}'")
    tidy = tidy_sections(sections, duration)
    if not tidy:
        raise ValueError("The song needs at least one section")
    return tidy


def beat_grid(bpm: float, offset: float, duration: float) -> tuple[list[float], list[float]]:
    """``(beats, downbeats)`` for a steady tempo whose bars start at ``offset``."""
    period = 60 / bpm
    beats: list[float] = []
    downbeats: list[float] = []
    index = -int(offset / period + 1e-6)
    while (time := offset + index * period) < duration:
        beats.append(round(max(0.0, time), 3))
        if index % BEATS_PER_BAR == 0:
            downbeats.append(beats[-1])
        index += 1
    return beats, downbeats


def section_energy(energy: Sequence[float], start: float, end: float) -> float:
    """Average loudness between two times, from the per-second energy."""
    if not energy:
        return 0.0
    first = min(int(start), len(energy) - 1)
    last = max(first + 1, min(len(energy), round(end)))
    part = energy[first:last]
    return round(sum(part) / len(part), 3)


def section_names(sections: Sequence[Mapping[str, Any]]) -> list[str]:
    """"Verse 1", "Verse 2", "Bridge": numbered only when the song has more than one of them."""
    labels = [str(section["label"]) for section in sections]
    return [
        f"{label.capitalize()} {labels[:index + 1].count(label)}" if labels.count(label) > 1 else label.capitalize()
        for index, label in enumerate(labels)
    ]


def section_at(sections: Sequence[Mapping[str, Any]], time: float) -> int:
    """The index of the section playing at ``time``; the last one at the very end of the song."""
    return max((index for index, section in enumerate(sections) if section["start"] <= time + 0.001), default=0)
