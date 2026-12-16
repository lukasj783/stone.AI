"""The paid models that listen to a song: one function per model, each returning plain data.

* Vocals: WaveSpeed's vocal isolator. The clean voice gives better lyric times, and the
  singing models need it later (they ask for speech without music).
* Structure: the all-in-one music structure model on Replicate (beats, bars, verse, chorus).
* Lyrics: ElevenLabs Scribe, which gives every word its time and understands Swahili.
"""

import time
from typing import Any

import httpx

from core.config import get_settings
from core.provider_errors import ProviderServiceError
from services.elevenlabs_client import transcribe_audio
from services.wavespeed_service import WaveSpeedServiceError, _create_wavespeed_client, wavespeed_error_from

VOCAL_MODEL = "wavespeed-ai/audio-vocal-isolator"
VOCAL_TIMEOUT_SECONDS = 600.0

REPLICATE_PREDICTIONS_URL = "https://api.replicate.com/v1/predictions"
# cwalo/all-in-one-music-structure-analysis. A community model, so it is called by version.
STRUCTURE_MODEL_VERSION = "6deeba047db17da69e9826c0285cd137cd2a81af05eb44ff496b7acd69b3a383"
# It normally takes two minutes; a cold start can add several more.
STRUCTURE_DEADLINE_SECONDS = 900.0
STRUCTURE_POLL_SECONDS = 3.0
HTTP_TIMEOUT_SECONDS = 90.0


class SongStructureError(ProviderServiceError):
    provider = "Replicate"


def isolate_vocals(song_url: str) -> str:
    """URL of the song's voice without the music (a temporary WaveSpeed link)."""
    try:
        output = _create_wavespeed_client().run(VOCAL_MODEL, {"audio": song_url}, timeout=VOCAL_TIMEOUT_SECONDS)
    except Exception as error:
        raise wavespeed_error_from("Separating the vocals failed", error) from error
    outputs = output.get("outputs") if isinstance(output, dict) else None
    # The first output is the voice, the second the music.
    if not isinstance(outputs, list) or not outputs or not isinstance(outputs[0], str):
        raise WaveSpeedServiceError("Separating the vocals failed: WaveSpeed returned no vocals")
    return outputs[0]


def analyse_structure(song_url: str) -> Any:
    """The structure model's JSON for a song; see ``song_sections.parse_structure``."""
    token = get_settings().replicate_api_token
    if not token:
        raise SongStructureError("REPLICATE_API_TOKEN is not configured")
    with httpx.Client(timeout=HTTP_TIMEOUT_SECONDS, headers={"Authorization": f"Bearer {token}"}) as client:
        response = client.post(
            REPLICATE_PREDICTIONS_URL, json={"version": STRUCTURE_MODEL_VERSION, "input": {"music_input": song_url}},
        )
        response.raise_for_status()
        prediction = response.json()
        deadline = time.monotonic() + STRUCTURE_DEADLINE_SECONDS
        while prediction.get("status") in {"starting", "processing"}:
            if time.monotonic() > deadline:
                raise SongStructureError("Finding the song's sections took too long. Try again.")
            time.sleep(STRUCTURE_POLL_SECONDS)
            poll = client.get(prediction["urls"]["get"])
            poll.raise_for_status()
            prediction = poll.json()
    if prediction.get("status") != "succeeded":
        reason = str(prediction.get("error") or "no reason given")
        raise SongStructureError(f"Finding the song's sections failed: {reason}", provider_message=reason)
    files = prediction.get("output")
    result_url = next(
        (url for url in files if isinstance(url, str) and url.split("?")[0].endswith(".json")), None,
    ) if isinstance(files, list) else None
    if not result_url:
        raise SongStructureError("Finding the song's sections failed: the model returned no result file")
    # A separate request without the API key: the file is on a public download host.
    result = httpx.get(result_url, timeout=HTTP_TIMEOUT_SECONDS, follow_redirects=True)
    result.raise_for_status()
    return result.json()


def transcribe_song(content: bytes, extension: str, language: str | None) -> Any:
    """ElevenLabs Scribe's answer for the song or its vocals; see ``song_lyrics.clean_words``."""
    settings = get_settings()
    return transcribe_audio(
        api_key=settings.elevenlabs_api_key or "",
        content=content,
        filename=f"song.{extension}",
        model_id=settings.elevenlabs_stt_model,
        language_code=language,
    )
