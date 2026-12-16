"""Fill a music video's shots: what each one shows, who is in it, where, and how it is filmed.

The shots' times are already fixed (services/shot_cuts.py). The app's text model (GEMINI_MODEL
on Replicate, the one that writes scripts) reads the song map, the lyrics under every shot, the
music director's proposal when there is one, and the people, places and objects the user has.
"""

from collections.abc import Mapping, Sequence
from typing import Any

from services.gemini_client import run_gemini
from services.song_sections import section_at, section_energy, section_names
from services.storyboard_shot_planner import (
    CAMERA_ANGLES,
    DEFAULT_CAMERA_ANGLE,
    DEFAULT_SHOT_SIZE,
    SHOT_SIZES,
    _parse_json,
    _pick,
)

SHOT_TYPES = ("performance", "dance", "story", "detail")
CAMERA_MOTIONS = (
    "static", "slow push in", "pull back", "pan left", "pan right", "tilt up", "tilt down",
    "tracking shot", "orbit", "handheld", "crane up", "crane down", "whip pan",
)
DEFAULT_CAMERA_MOTION = "static"
ROLES = ("main", "supporting", "extra")
MAX_NAME_CHARS = 80
MAX_TEXT_CHARS = 2000
MAX_ENTITIES = 20
DEADLINE_SECONDS = 600.0
# Above this share of shots left empty, the answer is thrown away instead of shown.
MAX_EMPTY_SHARE = 0.25

SYSTEM_INSTRUCTION = """\
You are an experienced music video director. You turn a song into a complete shot list, where
every shot already has its exact place in the song. You reply with raw JSON only."""


class ShotPlanError(RuntimeError):
    """The model's answer can't be used as a plan; the message is for the user."""


def clean_text(value: Any, limit: int = MAX_TEXT_CHARS) -> str:
    return " ".join(value.split())[:limit].strip() if isinstance(value, str) else ""


def name_key(name: str) -> str:
    return " ".join(name.casefold().split())


def _clock(seconds: float) -> str:
    return f"{int(seconds // 60)}:{seconds % 60:04.1f}"


def sung_in(shot: Mapping[str, Any], lyric_lines: Sequence[Mapping[str, Any]]) -> list[str]:
    """The lyric lines heard during a shot, also when they began before it."""
    return [
        line["text"] for line in lyric_lines
        if line["start"] is not None
        and min(line["end"], shot["end"]) - max(line["start"], shot["start"]) >= min(0.3, (line["end"] - line["start"]) / 2)
    ]


def _loudness(energy: float) -> str:
    return "loud" if energy >= 0.66 else "medium" if energy >= 0.33 else "quiet"


def _listed(title: str, entries: Sequence[tuple[str, str]]) -> list[str]:
    if not entries:
        return []
    return [f"{title}:", *(f"- {name}: {description}" if description else f"- {name}" for name, description in entries)]


def planner_prompt(
    song: Mapping[str, Any],
    shots: Sequence[Mapping[str, Any]],
    known: Mapping[str, Sequence[tuple[str, str]]],
    note: str,
) -> str:
    """``known`` holds (name, description) pairs under ``characters``, ``places`` and ``objects``."""
    names = section_names(song["sections"])
    direction = song.get("direction") or {}
    ideas = {idea["section_id"]: idea for idea in direction.get("sections") or []}
    lines = [f"SONG: {_clock(song['duration'])} long" + (f", {song['bpm']:g} BPM" if song["bpm"] else "")]
    for field, title in (("summary", "ABOUT"), ("mood", "MOOD"), ("story", "CONCEPT TO FOLLOW"), ("look", "LOOK TO FOLLOW")):
        if direction.get(field):
            lines.append(f"{title}: {direction[field]}")

    lines.extend(_listed("\nPEOPLE THE USER ALREADY HAS", known["characters"]))
    lines.extend(_listed("\nPLACES THE USER ALREADY HAS", known["places"]))
    lines.extend(_listed("\nOBJECTS THE USER ALREADY HAS", known["objects"]))
    if note.strip():
        lines.append(f"\nWHAT THE USER WANTS (more important than anything else here):\n{note.strip()}")

    lines.append("\nSHOTS TO FILL, with what is sung during each:")
    current = None
    for number, shot in enumerate(shots, start=1):
        index = section_at(song["sections"], shot["start"])
        section = song["sections"][index]
        if section["id"] != current:
            current = section["id"]
            energy = section_energy(song["energy"], section["start"], section["end"])
            idea = ideas.get(current)
            lines.append(f"[{names[index]}, {_loudness(energy)}]" + (f" Idea ({idea['shot_type']}): {idea['idea']}" if idea else ""))
        sung = " / ".join(sung_in(shot, song["lyric_lines"]))
        lines.append(f"{number}. {shot['end'] - shot['start']:.1f} s" + (f' sung: "{sung}"' if sung else " nothing sung"))

    lines.append(f"""
RULES
- Fill every shot from 1 to {len(shots)} exactly once. Never add, skip, join or reorder shots.
- "characters", "places" and "objects" list everyone and everything the video needs. Use what the user already has,
  with exactly the same names, and add new ones only when the concept needs them. Keep it small: few people, few places.
- In a character's description give their age, build, hair and clothes; in a place's description what it looks like and
  the time of day. They must look the same in every shot, so be specific.
- "type" is one of {", ".join(SHOT_TYPES)}. performance: the artist sings to camera, only where something is sung.
  dance: choreography. story: acting. detail: places, hands, objects.
- Follow the song: show what is sung or what it means. Quiet sections are calm and intimate, loud ones bigger and livelier.
  When the chorus returns, keep its pictures recognisable and develop them.
- Mix performance with the other types, and change the shot size or angle between neighbouring shots, so that every cut is felt.
- "description" is one or two present-tense sentences of what one still frame shows: who, where, what they do, the light.
  Use the listed names instead of pronouns. Only what can happen in the shot's few seconds. Never any text, captions or lyrics
  in the picture.
- "place" is one of the places, "characters" and "objects" only the listed ones that are visible.
- "shot_size" is one of: {", ".join(SHOT_SIZES)}.
- "camera_angle" is one of: {", ".join(CAMERA_ANGLES)}.
- "camera_motion" is one of: {", ".join(CAMERA_MOTIONS)}.
- Write in plain English, whatever the song's language.

Output ONLY valid JSON in this shape, with no markdown fences:
{{
  "concept": "The video from beginning to end, in one paragraph.",
  "look": "Colour, light, camera and wardrobe shared by the whole video.",
  "characters": [{{"name": "NAME", "role": "{'|'.join(ROLES)}", "description": "..."}}],
  "places": [{{"name": "NAME", "description": "..."}}],
  "objects": [{{"name": "NAME", "description": "..."}}],
  "shots": [{{
    "number": 1, "type": "story", "description": "...", "shot_size": "wide shot", "camera_angle": "eye level",
    "camera_motion": "slow push in", "characters": ["NAME"], "place": "NAME", "objects": []
  }}]
}}""")
    return "\n".join(lines)


def clean_entities(entries: Any, *, with_role: bool = False) -> list[dict[str, str]]:
    """Named things with a description, each name once."""
    cleaned: dict[str, dict[str, str]] = {}
    for entry in entries if isinstance(entries, list) else []:
        if not isinstance(entry, Mapping):
            continue
        name = clean_text(entry.get("name"), MAX_NAME_CHARS)
        if not name or name_key(name) in cleaned or len(cleaned) >= MAX_ENTITIES:
            continue
        entity = {"name": name, "description": clean_text(entry.get("description"))}
        if with_role:
            entity["role"] = _pick(entry.get("role"), ROLES, "supporting")
        cleaned[name_key(name)] = entity
    return list(cleaned.values())


def _known_names(names: Any, entities: Sequence[Mapping[str, str]]) -> list[str]:
    by_key = {name_key(entity["name"]): entity["name"] for entity in entities}
    found = [by_key.get(name_key(name)) for name in names if isinstance(name, str)] if isinstance(names, list) else []
    return list(dict.fromkeys(name for name in found if name))


def clean_shot(raw: Mapping[str, Any], content: Mapping[str, Any]) -> dict[str, Any]:
    """What one shot shows, limited to the people, places and objects of the plan."""
    places = _known_names([raw.get("place")], content["places"])
    return {
        "type": _pick(raw.get("type"), SHOT_TYPES, "story"),
        "description": clean_text(raw.get("description")),
        "shot_size": _pick(raw.get("shot_size"), SHOT_SIZES, DEFAULT_SHOT_SIZE),
        "camera_angle": _pick(raw.get("camera_angle"), CAMERA_ANGLES, DEFAULT_CAMERA_ANGLE),
        "camera_motion": _pick(raw.get("camera_motion"), CAMERA_MOTIONS, DEFAULT_CAMERA_MOTION),
        "characters": _known_names(raw.get("characters"), content["characters"]),
        "place": places[0] if places else "",
        "objects": _known_names(raw.get("objects"), content["objects"]),
    }


def read_plan(answer: str, shots: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """The model's JSON as a plan for exactly these shots; ones it skipped are left to describe."""
    try:
        payload = _parse_json(answer)
    except ValueError as error:
        raise ShotPlanError("The plan couldn't be read. Try again.") from error
    if not isinstance(payload, Mapping):
        raise ShotPlanError("The plan couldn't be read. Try again.")
    plan: dict[str, Any] = {
        "concept": clean_text(payload.get("concept")),
        "look": clean_text(payload.get("look")),
        "characters": clean_entities(payload.get("characters"), with_role=True),
        "places": clean_entities(payload.get("places")),
        "objects": clean_entities(payload.get("objects")),
    }
    answers: dict[int, Mapping[str, Any]] = {}
    for raw in payload.get("shots") or []:
        if isinstance(raw, Mapping) and isinstance(raw.get("number"), int):
            answers.setdefault(raw["number"], raw)
    plan["shots"] = []
    for number, shot in enumerate(shots, start=1):
        content = clean_shot(answers.get(number, {}), plan)
        if not content["place"] and plan["shots"]:
            content["place"] = plan["shots"][-1]["place"]
        plan["shots"].append({"id": shot["id"], "start": shot["start"], "end": shot["end"], **content})
    empty = sum(1 for shot in plan["shots"] if not shot["description"])
    if empty > len(shots) * MAX_EMPTY_SHARE:
        raise ShotPlanError(f"The plan came back incomplete: {empty} of {len(shots)} shots were missing. Try again.")
    return plan


def plan_shots(
    song: Mapping[str, Any],
    shots: Sequence[Mapping[str, Any]],
    known: Mapping[str, Sequence[tuple[str, str]]],
    note: str,
) -> dict[str, Any]:
    """Ask the text model to fill the song's shots. One paid request."""
    answer = run_gemini(
        planner_prompt(song, shots, known, note),
        system_instruction=SYSTEM_INSTRUCTION,
        thinking_level="high",
        deadline_seconds=DEADLINE_SECONDS,
    )
    return read_plan(answer, shots)
