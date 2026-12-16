import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import httpx

from core.provider_errors import ProviderServiceError, describe_error
from services import song_models
from services.elevenlabs_client import ElevenLabsError, transcribe_audio

PREDICTION = "https://api.replicate.com/v1/predictions/p1"


class SongModelsTest(unittest.TestCase):
    def structure(self, *answers: dict) -> tuple[object, list[httpx.Request]]:
        """Run ``analyse_structure`` against these prediction answers, then a result file."""
        seen: list[httpx.Request] = []
        replies = list(answers)

        def reply(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            if request.url.host == "replicate.delivery":
                return httpx.Response(200, json={"bpm": 100})
            return httpx.Response(200, json={"urls": {"get": PREDICTION}, **replies.pop(0)})

        transport = httpx.MockTransport(reply)
        real_client = httpx.Client
        with (
            patch.object(song_models.httpx, "Client", lambda **options: real_client(transport=transport, **options)),
            patch.object(song_models.httpx, "get", lambda url, **options: real_client(transport=transport).get(url)),
            patch.object(song_models.time, "sleep"),
            patch.object(song_models, "get_settings", lambda: SimpleNamespace(replicate_api_token="secret")),
        ):
            return song_models.analyse_structure("https://store/song.mp3"), seen

    def test_the_structure_file_is_found_and_fetched_without_the_key(self) -> None:
        result, seen = self.structure(
            {"status": "starting"}, {"status": "processing"},
            {"status": "succeeded", "output": ["https://replicate.delivery/a/song.png", "https://replicate.delivery/a/song.json"]},
        )
        self.assertEqual(result, {"bpm": 100})
        self.assertEqual(json.loads(seen[0].content), {
            "version": song_models.STRUCTURE_MODEL_VERSION, "input": {"music_input": "https://store/song.mp3"},
        })
        self.assertEqual(seen[0].headers["authorization"], "Bearer secret")
        self.assertNotIn("authorization", seen[-1].headers)

    def test_a_failed_or_empty_structure_is_an_error(self) -> None:
        with self.assertRaisesRegex(ProviderServiceError, "out of memory"):
            self.structure({"status": "failed", "error": "out of memory"})
        with self.assertRaisesRegex(ProviderServiceError, "no result file"):
            self.structure({"status": "succeeded", "output": []})

    def test_the_first_isolator_output_is_the_voice(self) -> None:
        def client(result: object) -> SimpleNamespace:
            def run(_model: str, _input: dict, timeout: float) -> object:
                if isinstance(result, Exception):
                    raise result
                return result
            return SimpleNamespace(run=run)

        def isolate(result: object) -> str:
            with patch.object(song_models, "_create_wavespeed_client", lambda: client(result)):
                return song_models.isolate_vocals("https://store/song.mp3")

        self.assertEqual(isolate({"outputs": ["https://w/vocals.mp3", "https://w/music.mp3"]}), "https://w/vocals.mp3")
        with self.assertRaisesRegex(ProviderServiceError, "no vocals"):
            isolate({"outputs": []})
        with self.assertRaises(ProviderServiceError) as caught:
            isolate(RuntimeError('HTTP 400: {"code":1407,"message":"insufficient credits"}'))
        self.assertIn("out of credit", describe_error(caught.exception))

    def test_transcription_asks_for_word_times(self) -> None:
        seen: list[bytes] = []

        def reply(request: httpx.Request) -> httpx.Response:
            seen.append(request.read())
            return httpx.Response(200, json={"words": []})

        options = dict(api_key="k", content=b"ID3", filename="song.mp3", model_id="scribe_v2")
        transcribe_audio(**options, language_code="sw", client=httpx.Client(transport=httpx.MockTransport(reply)))
        for part in (b'name="timestamps_granularity"\r\n\r\nword', b'name="language_code"\r\n\r\nsw', b'filename="song.mp3"'):
            self.assertIn(part, seen[0])
        refused = httpx.MockTransport(lambda _request: httpx.Response(401, json={"detail": "bad key"}))
        with self.assertRaisesRegex(ElevenLabsError, "bad key"):
            transcribe_audio(**options, client=httpx.Client(transport=refused))


if __name__ == "__main__":
    unittest.main()
