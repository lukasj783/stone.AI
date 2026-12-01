"""Gemini 3.8 Flash text to speech through WaveSpeed (``google/gemini-3.8-flash/text-to-speech``).

Gemini speaks with one of 30 preset voices. Delivery (tone, pace, accent, emotion) is directed
in plain words through ``style_instructions`` rather than [tags] inside the text; inline vocal
events such as ``<laugh>`` or ``<sigh>`` may still appear in the text. WaveSpeed returns the URL
of a WAV file. Docs: https://wavespeed.ai/docs/docs-api/google/gemini-3.8-flash/text-to-speech
"""

import io
import os
import wave

from services.wavespeed_service import (
    WaveSpeedServiceError,
    _create_wavespeed_client,
    _download_file_bytes,
    _extract_output_urls,
    wavespeed_error_from,
)

GEMINI_TTS_MODEL = "google/gemini-3.8-flash/text-to-speech"
GEMINI_TEXT_MAX_CHARS = 8000
GEMINI_STYLE_MAX_CHARS = 2000
DEFAULT_GEMINI_VOICE = "Kore"
GEMINI_TTS_TIMEOUT_SECONDS = 300.0

# The preset voices and the character Google gives each one.
GEMINI_VOICES: dict[str, str] = {
    "Achernar": "Soft",
    "Achird": "Friendly",
    "Algenib": "Gravelly",
    "Algieba": "Smooth",
    "Alnilam": "Firm",
    "Aoede": "Breezy",
    "Autonoe": "Bright",
    "Callirrhoe": "Easy-going",
    "Charon": "Informative",
    "Despina": "Smooth",
    "Enceladus": "Breathy",
    "Erinome": "Clear",
    "Fenrir": "Excitable",
    "Gacrux": "Mature",
    "Iapetus": "Clear",
    "Kore": "Firm",
    "Laomedeia": "Upbeat",
    "Leda": "Youthful",
    "Orus": "Firm",
    "Puck": "Upbeat",
    "Pulcherrima": "Forward",
    "Rasalgethi": "Informative",
    "Sadachbia": "Lively",
    "Sadaltager": "Knowledgeable",
    "Schedar": "Even",
    "Sulafat": "Warm",
    "Umbriel": "Easy-going",
    "Vindemiatrix": "Gentle",
    "Zephyr": "Bright",
    "Zubenelgenubi": "Casual",
}
_VOICES_BY_KEY = {name.casefold(): name for name in GEMINI_VOICES}


def gemini_configured() -> bool:
    return bool(os.environ.get("WAVESPEED_API_KEY"))


def gemini_voice_name(voice: str | None) -> str | None:
    """The preset's own spelling for ``voice`` ('kore' -> 'Kore'), or None if it is not a preset."""
    return _VOICES_BY_KEY.get(str(voice or "").strip().casefold())


def synthesize_gemini_speech(text: str, voice: str, style_instructions: str | None = None) -> bytes:
    """Speak ``text`` with a preset ``voice`` and return the WAV bytes.

    The WaveSpeed SDK submits the job once and polls for the result; a failed submit is not retried,
    since a retry after an unclear failure could start a second billed job.
    """
    params: dict[str, object] = {"text": text, "voice": voice}
    if style_instructions:
        params["style_instructions"] = style_instructions
    try:
        output = _create_wavespeed_client().run(GEMINI_TTS_MODEL, params, timeout=GEMINI_TTS_TIMEOUT_SECONDS)
        urls = _extract_output_urls(output)
        if not urls:
            raise WaveSpeedServiceError(f"WaveSpeed returned no audio. Last output: {output!r}")
        return _download_file_bytes(urls[0])
    except Exception as error:
        raise wavespeed_error_from("Gemini speech generation failed", error) from error


def wav_duration_seconds(audio: bytes) -> float | None:
    try:
        with wave.open(io.BytesIO(audio)) as clip:
            rate = clip.getframerate()
            return round(clip.getnframes() / rate, 3) if rate else None
    except (wave.Error, EOFError):
        return None
