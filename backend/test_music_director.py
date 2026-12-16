"""The music director against a pretend Google server on this machine: nothing is sent to Google."""

import base64
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace
from unittest.mock import patch

from core.provider_errors import describe_error
from services import music_director
from services.music_director import MusicDirectorError, direct_song, director_prompt, read_answer, song_fingerprint

SONG = {
    "duration": 60.0, "bpm": 100.5,
    "sections": [
        {"id": "a", "label": "verse", "start": 0, "end": 24.2}, {"id": "b", "label": "chorus", "start": 24.2, "end": 60},
    ],
    "lyric_lines": [
        {"text": "Nakupenda sana", "start": 10.0, "end": 12.0}, {"text": "Wewe ni wangu", "start": 25.0, "end": 27.0},
        {"text": "Milele", "start": None, "end": None},
    ],
}
IDEA = {"mood": "calm", "meaning": "He is in love.", "idea": "The artist walks  by the sea.", "shot_type": "performance"}
ANSWER = {
    "summary": "A love song.", "genre": "Bongo Flava", "mood": "warm", "themes": ["love", " "],
    "story": "Two friends meet.", "look": "Golden light.",
    "sections": [{"number": 2, **IDEA, "shot_type": "explosion"}, {"number": 1, **IDEA}, {"number": 9, **IDEA}, {"number": 1, **IDEA, "idea": "Twice"}],
}


def interaction(text: str, status: str = "completed") -> dict:
    return {"id": "i1", "status": status, "steps": [{"type": "model_output", "content": [{"type": "text", "text": text}]}]}


class PretendGoogle(BaseHTTPRequestHandler):
    reply: tuple[int, object] = (200, {})
    requests: list[tuple[str, dict, dict]] = []

    def do_POST(self) -> None:  # noqa: N802 - the name http.server calls
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        self.requests.append((self.path, {key.lower(): value for key, value in self.headers.items()}, body))
        status, payload = self.reply
        content = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def log_message(self, *_args: object) -> None:
        pass


def google_sdk_is_current() -> bool:
    try:
        from google import genai
    except ImportError:
        return False
    return hasattr(genai.Client, "interactions")


@unittest.skipUnless(google_sdk_is_current(), "needs google-genai 3.9 or newer (see requirements.txt)")
class DirectSongTest(unittest.TestCase):
    def setUp(self) -> None:
        from google import genai

        server = HTTPServer(("127.0.0.1", 0), PretendGoogle)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        PretendGoogle.requests = []
        real_client = genai.Client

        def local_client(*, api_key: str, http_options: object) -> object:
            http_options.base_url = f"http://127.0.0.1:{server.server_port}"
            return real_client(api_key=api_key, http_options=http_options)

        self.settings = SimpleNamespace(gemini_api_key="secret", music_director_model="gemini-4-neon")
        for patcher in (
            patch.object(genai, "Client", local_client), patch.object(music_director, "get_settings", lambda: self.settings),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def direct(self, status: int, payload: object) -> dict:
        PretendGoogle.reply = (status, payload)
        return direct_song(b"ID3song", SONG, [{"kind": "character", "name": "Amina"}], "At the beach")

    def test_the_song_is_sent_once_and_not_kept_by_google(self) -> None:
        direction = self.direct(200, interaction(json.dumps(ANSWER)))
        self.assertEqual(direction["story"], "Two friends meet.")
        [(path, headers, body)] = PretendGoogle.requests
        self.assertTrue(path.split("?")[0].endswith("/interactions"), path)
        self.assertEqual(headers["x-goog-api-key"], "secret")
        self.assertEqual((body["model"], body["store"]), ("gemini-4-neon", False))
        audio, text = body["input"][0]["content"]
        self.assertEqual((audio["type"], audio["mime_type"]), ("audio", "audio/mp3"))
        self.assertEqual(base64.b64decode(audio["data"]), b"ID3song")
        self.assertIn("At the beach", text["text"])
        self.assertEqual(body["response_format"]["schema"]["properties"]["sections"]["items"]["properties"]["number"]["maximum"], 2)

    def test_failures_are_explained_and_never_repeated(self) -> None:
        def google_error(code: int, message: str, reason: str = "") -> dict:
            return {"error": {"code": code, "message": message, "details": [{"reason": reason}]}}

        for status, payload, expected in (
            (400, google_error(400, "API key not valid.", "API_KEY_INVALID"), "Check GEMINI_API_KEY"),
            (402, google_error(402, "Your prepayment credits are depleted."), "Google is out of credit"),
            (429, google_error(429, "Quota exceeded for FreeTier, limit: 0"), "Google is out of credit"),
            (429, google_error(429, "Too many requests"), "too many requests"),
            (503, google_error(503, "Overloaded"), "can't be reached"),
            (400, google_error(400, "Bad schema"), "Google answered 400"),
            (200, interaction("{", "incomplete"), "stopped before it finished"),
            (200, interaction("not json"), "couldn't be read"),
        ):
            with self.subTest(expected):
                PretendGoogle.requests = []
                with self.assertRaises(MusicDirectorError) as caught:
                    self.direct(status, payload)
                self.assertIn(expected, describe_error(caught.exception))
                self.assertEqual(len(PretendGoogle.requests), 1)

    def test_without_a_key_nothing_is_sent(self) -> None:
        self.settings.gemini_api_key = None
        with self.assertRaises(MusicDirectorError) as caught:
            self.direct(200, {})
        self.assertIn("Add GEMINI_API_KEY", describe_error(caught.exception))
        self.assertEqual(PretendGoogle.requests, [])


class DirectionTest(unittest.TestCase):
    def test_the_prompt_puts_lyrics_under_their_section(self) -> None:
        prompt = director_prompt(SONG, [{"kind": "motion", "name": "Dance"}], "  ")
        self.assertIn("1:00.0 long at 100.5 BPM", prompt)
        self.assertIn('1. verse (0:00.0 to 0:24.2)\n   "Nakupenda sana"\n2. chorus (0:24.2 to 1:00.0)\n   "Wewe ni wangu"', prompt)
        self.assertIn('isn\'t known:\n   "Milele"', prompt)
        self.assertIn("- motion: Dance", prompt)
        self.assertNotIn("What the user wants", prompt)
        self.assertIn("may be instrumental", director_prompt({**SONG, "bpm": None, "lyric_lines": []}, [], ""))

    def test_ideas_belong_to_the_songs_sections(self) -> None:
        direction = read_answer(json.dumps(ANSWER), SONG["sections"])
        self.assertEqual(
            [(s["section_id"], s["idea"], s["shot_type"]) for s in direction["sections"]],
            [("a", "The artist walks by the sea.", "performance"), ("b", "The artist walks by the sea.", "story")],
        )
        self.assertEqual(direction["themes"], ["love"])
        for answer in ("[]", "{}", json.dumps({**ANSWER, "sections": []}), json.dumps({**ANSWER, "story": ""})):
            with self.assertRaises(MusicDirectorError):
                read_answer(answer, SONG["sections"])

    def test_the_fingerprint_follows_sections_and_words_only(self) -> None:
        before = song_fingerprint(SONG)
        self.assertEqual(song_fingerprint({**SONG, "bpm": 90}), before)
        self.assertNotEqual(song_fingerprint({**SONG, "lyric_lines": []}), before)
        self.assertNotEqual(song_fingerprint({**SONG, "sections": SONG["sections"][:1]}), before)


if __name__ == "__main__":
    unittest.main()
