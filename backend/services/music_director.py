"""The music director: Gemini 4 Neon listens to the song and says what the video should be.

The other steps measure the song (beats, sections, word times). This one understands it: what
it is about, how it feels, and an idea for every section of the song map. Times are never
taken from the model, because it only hears to the second: ideas are tied to the sections that
were already measured.

It runs on Google's own API through the ``google-genai`` SDK (GEMINI_API_KEY), not on Replicate.
"""

import base64
import hashlib
import json
from collections.abc import Mapping, Sequence
from typing import Any

from core.config import get_settings
from core.provider_errors import ProviderServiceError

TIMEOUT_SECONDS = 600
SHOT_TYPES = ("performance", "dance", "story", "detail")
TEXT_FIELDS = ("summary", "genre", "mood", "story", "look")
SECTION_FIELDS = ("mood", "meaning", "idea")
MAX_FIELD_CHARS = 2000
MAX_THEMES = 8
MAX_NOTE_CHARS = 2000

SYSTEM_INSTRUCTION = """\
You are an experienced music video director. You listen to a song and propose one clear,
filmable concept for its video.

- Listen to the recording itself: the voice, instruments, rhythm and how the energy moves. Use
  the lyrics for what the song means. They may be in Swahili, slang or a mix of languages.
- Only describe what you can hear or read. If the lyrics are missing, say so in the summary
  instead of inventing what is sung.
- Write in plain English, whatever the song's language. Quote sung words in their own language.
- Give every numbered section exactly one entry. Never change or add sections or times.
- Let the energy lead: quiet sections get calm, intimate pictures, loud ones movement and scale.
  When a section returns, such as the chorus, keep its idea recognisable and develop it.
- Each idea must work as a few seconds of film: who is in frame, where, what they do, the light.
- Choose the shot type that fits: performance (the artist sings to camera), dance, story (acting),
  detail (places, hands, objects). Sections without singing are not performance.
- Build on the people, places and objects the user already has; don't replace them.
- Follow the user's wishes over your own taste."""


class MusicDirectorError(ProviderServiceError):
    provider = "Google"


def _answer_schema(section_count: int) -> dict[str, Any]:
    text = {"type": "string"}
    return {
        "type": "object",
        "properties": {
            "summary": {**text, "description": "What the song is about, in two or three sentences"},
            "genre": {**text, "description": "Genre and main instruments, in a few words"},
            "mood": {**text, "description": "The overall feeling, in a few words"},
            "themes": {"type": "array", "items": text, "description": "Two to five themes, one or two words each"},
            "story": {**text, "description": "The video's concept from beginning to end, in one paragraph"},
            "look": {**text, "description": "Colour, light, camera and wardrobe shared by the whole video"},
            "sections": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "number": {"type": "integer", "minimum": 1, "maximum": section_count},
                        "mood": {**text, "description": "How this section feels, in a few words"},
                        "meaning": {**text, "description": "What is sung or happens in the music here, in one sentence"},
                        "idea": {**text, "description": "What we see, in one to three sentences"},
                        "shot_type": {"type": "string", "enum": list(SHOT_TYPES)},
                    },
                    "required": ["number", "mood", "meaning", "idea", "shot_type"],
                },
            },
        },
        "required": [*TEXT_FIELDS, "themes", "sections"],
    }


def _clock(seconds: float) -> str:
    return f"{int(seconds // 60)}:{seconds % 60:04.1f}"


def director_prompt(song: Mapping[str, Any], references: Sequence[Mapping[str, Any]], note: str) -> str:
    """Everything already known about the song, for the model to read while it listens."""
    lines = [f"The attached song is {_clock(song['duration'])} long" + (f" at {song['bpm']:g} BPM." if song["bpm"] else ".")]
    lines.append("\nSections and the lyrics sung in them:")
    lyrics = [line for line in song["lyric_lines"] if line["start"] is not None]
    for number, section in enumerate(song["sections"], start=1):
        lines.append(f"{number}. {section['label']} ({_clock(section['start'])} to {_clock(section['end'])})")
        lines.extend(f'   "{line["text"]}"' for line in lyrics if section["start"] <= line["start"] < section["end"])
    untimed = [line["text"] for line in song["lyric_lines"] if line["start"] is None]
    if untimed:
        lines.append("\nLyrics whose place in the song isn't known:")
        lines.extend(f'   "{text}"' for text in untimed)
    if not song["lyric_lines"]:
        lines.append("\nNo lyrics are available; it may be instrumental.")
    if references:
        lines.append("\nThe user already has these for the video:")
        lines.extend(f"- {reference['kind']}: {reference['name']}" for reference in references)
    if note.strip():
        lines.append(f"\nWhat the user wants:\n{note.strip()}")
    lines.append(f"\nPropose the video, with one entry for each of the {len(song['sections'])} sections.")
    return "\n".join(lines)


def _text(value: Any) -> str:
    return " ".join(value.split())[:MAX_FIELD_CHARS] if isinstance(value, str) else ""


def read_answer(answer: str, sections: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """The model's JSON as a direction whose ideas belong to the song's own sections."""
    try:
        payload = json.loads(answer)
    except ValueError as error:
        raise MusicDirectorError("The music director's answer couldn't be read. Try again.") from error
    if not isinstance(payload, Mapping):
        raise MusicDirectorError("The music director's answer couldn't be read. Try again.")
    ideas: dict[str, dict[str, Any]] = {}
    for entry in payload.get("sections") or []:
        number = entry.get("number") if isinstance(entry, Mapping) else None
        if not isinstance(number, int) or not 1 <= number <= len(sections):
            continue
        shot_type = entry.get("shot_type")
        ideas.setdefault(sections[number - 1]["id"], {
            **{field: _text(entry.get(field)) for field in SECTION_FIELDS},
            "shot_type": shot_type if shot_type in SHOT_TYPES else "story",
        })
    direction = {field: _text(payload.get(field)) for field in TEXT_FIELDS}
    if not direction["story"] or not ideas:
        raise MusicDirectorError("The music director gave no ideas for this song. Try again.")
    themes = payload.get("themes")
    direction["themes"] = [theme for theme in map(_text, themes if isinstance(themes, list) else []) if theme][:MAX_THEMES]
    direction["sections"] = [{"section_id": s["id"], **ideas[s["id"]]} for s in sections if s["id"] in ideas]
    return direction


def song_fingerprint(song: Mapping[str, Any]) -> str:
    """Changes when the sections or the words do, which makes the director's ideas out of date."""
    known = [
        [[section["id"], section["label"], section["start"]] for section in song["sections"]],
        [line["text"] for line in song["lyric_lines"]],
    ]
    return hashlib.sha256(json.dumps(known, ensure_ascii=False).encode()).hexdigest()[:16]


def _explained(error: Exception) -> MusicDirectorError:
    """The SDK's error with a status the app can explain (see core/provider_errors.py)."""
    status = getattr(error, "status_code", None) or getattr(error, "code", None)
    text = f"{error} {getattr(error, 'body', '') or ''}"
    if status == 400 and "API_KEY_INVALID" in text:
        return MusicDirectorError("Google rejected the API key", status=401)
    if status == 429 and ("FreeTier" in text or "limit: 0" in text):
        # Neon has no free tier, so a key without billing is refused as over its quota of zero.
        return MusicDirectorError("Google refused the request", status=429, provider_message="quota exceeded")
    if isinstance(status, int):
        return MusicDirectorError(f"The music director couldn't run (Google answered {status})", status=status)
    # No answer at all.
    return MusicDirectorError("Google didn't answer", status=504 if "timed out" in text.lower() else 503)


def direct_song(
    audio: bytes, song: Mapping[str, Any], references: Sequence[Mapping[str, Any]], note: str,
) -> dict[str, Any]:
    """Let the model hear the song (an MP3 under 14 MB) and return its direction."""
    settings = get_settings()
    if not settings.gemini_api_key:
        raise MusicDirectorError(
            "The music director needs a Google API key. Add GEMINI_API_KEY to backend/.env and restart the API."
        )
    # Imported here so that only this step fails when the package isn't installed.
    try:
        from google import genai
        from google.genai import types
    except ImportError as error:
        raise MusicDirectorError(
            "The google-genai package isn't installed. Run pip install -r requirements.txt and restart the API."
        ) from error

    client = genai.Client(
        api_key=settings.gemini_api_key,
        # One attempt: a request that timed out may still be charged, so it isn't repeated unasked.
        http_options=types.HttpOptions(retry_options=types.HttpRetryOptions(attempts=1)),
    )
    try:
        interaction = client.interactions.create(
            model=settings.music_director_model,
            system_instruction=SYSTEM_INSTRUCTION,
            input=[
                {"type": "audio", "data": base64.b64encode(audio).decode(), "mime_type": "audio/mp3"},
                {"type": "text", "text": director_prompt(song, references, note)},
            ],
            response_format={
                "type": "text", "mime_type": "application/json", "schema": _answer_schema(len(song["sections"])),
            },
            generation_config={"thinking_level": "high"},
            # Otherwise Google keeps the song, which may not be released yet, for 55 days.
            store=False,
            timeout=TIMEOUT_SECONDS,
        )
    except Exception as error:
        raise _explained(error) from error
    if interaction.status != "completed":
        raise MusicDirectorError(f"The music director stopped before it finished ({interaction.status}). Try again.")
    return read_answer(interaction.output_text or "", song["sections"])
