import threading
import time
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient

from main import app
from services import song_analysis as songs
from services import music_director, song_models
from services.song_audio import SAMPLE_RATE
from services.wavespeed_service import WaveSpeedServiceError

PROJECT = "6b1f2c1e-0000-4000-8000-000000000001"
OTHER_PROJECT = "6b1f2c1e-0000-4000-8000-000000000002"
SONG_URL = f"/api/music-video/{PROJECT}/song"
REFERENCES_URL = f"/api/music-video/{PROJECT}/references"
STRUCTURE = {
    "bpm": 120, "beats": [0.5 * index for index in range(80)], "downbeats": [2.0 * index for index in range(20)],
    "segments": [
        {"start": 0, "end": 10, "label": "intro"}, {"start": 10, "end": 24, "label": "verse"},
        {"start": 24, "end": 40, "label": "chorus"},
    ],
}
WORDS = {"words": [
    {"text": text, "start": start, "end": start + 0.4, "type": "word"}
    for text, start in (("nakupenda", 11.0), ("sana", 11.5), ("wewe", 25.0), ("ni", 25.5), ("wangu", 26.0))
]}


DIRECTION = {
    "summary": "A love song.", "genre": "Bongo Flava", "mood": "warm", "themes": ["love"],
    "story": "Two friends meet at the beach.", "look": "Golden light.",
}


def direct(_audio: bytes, song: dict, _references: list, _note: str) -> dict:
    """What ``music_director.direct_song`` answers, for whatever sections the song has."""
    return {**DIRECTION, "sections": [
        {"section_id": section["id"], "mood": "calm", "meaning": "He sings.", "idea": "At sea.", "shot_type": "story"}
        for section in song["sections"]
    ]}


class FakeQuery:
    def __init__(self, tables: dict, name: str, lock: threading.Lock) -> None:
        self.rows, self.lock = tables.setdefault(name, []), lock
        self.filters: list[tuple[str, object]] = []
        self.action, self.values = "select", {}

    def select(self, *_): return self
    def order(self, *_): return self
    def limit(self, *_): return self

    def eq(self, column, value):
        self.filters.append((column, value))
        return self

    def update(self, values):
        self.action, self.values = "update", values
        return self

    def insert(self, values):
        self.action, self.values = "insert", values
        return self

    def upsert(self, values, on_conflict):
        self.filters.append((on_conflict, values[on_conflict]))
        self.action, self.values = "upsert", values
        return self

    def delete(self):
        self.action = "delete"
        return self

    def execute(self):
        with self.lock:
            found = [row for row in self.rows if all(row.get(column) == value for column, value in self.filters)]
            if self.action == "insert" or (self.action == "upsert" and not found):
                row = {"id": f"00000000-0000-4000-8000-{len(self.rows):012d}", **deepcopy(self.values)}
                self.rows.append(row)
                found = [row]
            elif self.action in {"update", "upsert"}:
                for row in found:
                    row.update(deepcopy(self.values))
            elif self.action == "delete":
                for row in found:
                    self.rows.remove(row)
            return SimpleNamespace(data=deepcopy(found))


class FakeSupabase:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict]] = {"projects": [{"id": PROJECT}]}
        self.lock = threading.Lock()
        self.removed: list[tuple[str, list[str]]] = []
        self.storage = SimpleNamespace(from_=lambda bucket: SimpleNamespace(
            remove=lambda names: self.removed.append((bucket, names)),
        ))

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self.tables, name, self.lock)


class SongApiTest(unittest.TestCase):
    def setUp(self) -> None:
        self.supabase = FakeSupabase()
        self.client = TestClient(app)
        samples = np.random.default_rng(1).normal(0, 0.1, SAMPLE_RATE * 40).astype(np.float32)
        self.mocks = {}
        for target, value in {
            "services.song_analysis.require_supabase_client": lambda: self.supabase,
            "services.music_video_references.require_supabase_client": lambda: self.supabase,
            "services.song_analysis.decode_song": lambda _content: samples,
            "services.song_analysis._upload_bytes_to_bucket": lambda _bucket, _bytes, name, _type: f"https://store/{name}",
            "services.song_analysis._download_file_bytes": lambda _url: b"audio",
            "services.song_analysis.for_listening": lambda _content: b"small mp3",
        }.items():
            patcher = patch(target, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        for name, answer in {
            "isolate_vocals": "https://wavespeed/vocals.wav", "analyse_structure": STRUCTURE, "transcribe_song": WORDS,
        }.items():
            patcher = patch.object(song_models, name, return_value=answer)
            self.mocks[name] = patcher.start()
            self.addCleanup(patcher.stop)
        # The director is always faked here: Gemini is never called by the tests.
        patcher = patch.object(music_director, "direct_song", side_effect=direct)
        self.mocks["direct_song"] = patcher.start()
        self.addCleanup(patcher.stop)

    def upload(self, lyrics: str = "", language: str = "sw"):
        return self.client.post(SONG_URL, files={"file": ("My song.mp3", b"mp3")}, data={"lyrics": lyrics, "language": language})

    def song(self) -> dict:
        return self.client.get(f"/api/music-video/{PROJECT}").json()["song"]

    def finished(self) -> dict:
        deadline = time.monotonic() + 10
        while (song := self.song())["status"] == "running":
            self.assertLess(time.monotonic(), deadline, "the analysis never finished")
            time.sleep(0.01)
        return song

    def test_a_song_becomes_a_map(self) -> None:
        self.assertIsNone(self.song())
        response = self.upload("[Verse]\nNakupenda sana\n[Chorus]\nWewe ni wangu")
        self.assertEqual(response.status_code, 200, response.text)
        started = response.json()
        self.assertEqual((started["file_name"], started["duration"], len(started["energy"])), ("My song.mp3", 40, 40))

        song = self.finished()
        self.assertEqual((song["status"], song["error_message"]), ("ready", None))
        self.assertEqual({step["status"] for step in song["steps"].values()}, {"done"})
        self.assertEqual((song["bpm"], song["beat_offset"], len(song["beats"])), (120, 0, 80))
        self.assertEqual(
            [(s["label"], s["start"], s["end"]) for s in song["sections"]],
            [("intro", 0, 10), ("verse", 10, 24), ("chorus", 24, 40)],
        )
        self.assertTrue(all(0 < section["energy"] <= 1 for section in song["sections"]))
        self.assertEqual(
            [(line["text"], line["start"], line["timed"]) for line in song["lyric_lines"]],
            [("Nakupenda sana", 11, True), ("Wewe ni wangu", 25, True)],
        )
        # The lyrics are timed on the stored vocals, in the chosen language.
        self.assertIn("song_vocals_", song["vocals_url"])
        self.assertEqual(self.mocks["transcribe_song"].call_args.args, (b"audio", "wav", "sw"))
        self.assertNotIn("words", song)

    def test_a_failed_step_keeps_the_rest_and_only_it_runs_again(self) -> None:
        self.mocks["isolate_vocals"].side_effect = WaveSpeedServiceError("x", code=1407)
        self.mocks["analyse_structure"].side_effect = RuntimeError("no answer")
        self.upload()
        song = self.finished()
        self.assertEqual(song["status"], "ready")
        self.assertIn("out of credit", song["steps"]["vocals"]["message"])
        self.assertEqual(song["steps"]["structure"], {"status": "failed", "message": "no answer"})
        self.assertEqual({section["label"] for section in song["sections"]}, {"part"})
        self.assertEqual([line["text"] for line in song["lyric_lines"]], ["nakupenda sana", "wewe ni wangu"])

        self.mocks["isolate_vocals"].side_effect = self.mocks["analyse_structure"].side_effect = None
        response = self.client.post(f"{SONG_URL}/analyse", json={})
        self.assertEqual(response.status_code, 200, response.text)
        song = self.finished()
        self.assertEqual([section["label"] for section in song["sections"]], ["intro", "verse", "chorus"])
        self.assertEqual(song["language"], "sw")
        self.assertEqual(self.mocks["transcribe_song"].call_count, 1)

    def test_the_director_hears_the_finished_map_and_proposes_the_video(self) -> None:
        self.upload("[Chorus]\nNakupenda sana")
        song = self.finished()
        audio, heard, references, note = self.mocks["direct_song"].call_args.args
        self.assertEqual((audio, references, note), (b"small mp3", [], ""))
        # It gets the sections with the user's own headings, and the timed lyrics.
        self.assertEqual([section["label"] for section in heard["sections"]], ["intro", "chorus", "chorus"])
        self.assertEqual(heard["lyric_lines"][0]["start"], 11)
        self.assertEqual(song["direction"]["story"], DIRECTION["story"])
        self.assertEqual([s["section_id"] for s in song["direction"]["sections"]], [s["id"] for s in song["sections"]])
        self.assertFalse(song["direction"]["is_outdated"])

    def test_the_director_can_be_asked_again_without_the_paid_listening(self) -> None:
        self.upload()
        song = self.finished()
        edit = {"run_id": song["run_id"], "confirmed": True, "sections": [{"id": "new", "label": "chorus", "start": 0}]}
        saved = self.client.patch(SONG_URL, json=edit).json()
        self.assertTrue(saved["direction"]["is_outdated"])

        self.client.post(f"{SONG_URL}/analyse", json={"steps": ["director"], "director_note": " At the beach "})
        song = self.finished()
        self.assertEqual(self.mocks["direct_song"].call_args.args[3], "At the beach")
        self.assertEqual((song["director_note"], song["direction"]["is_outdated"]), ("At the beach", False))
        self.assertEqual([section["section_id"] for section in song["direction"]["sections"]], ["new"])
        # The sections were the user's and stay confirmed; nothing else was bought again.
        self.assertIsNotNone(song["confirmed_at"])
        self.assertEqual([self.mocks[name].call_count for name in ("isolate_vocals", "transcribe_song")], [1, 1])

    def test_without_credit_at_google_the_rest_of_the_song_is_ready(self) -> None:
        self.mocks["direct_song"].side_effect = music_director.MusicDirectorError("x", status=429, provider_message="quota exceeded")
        self.upload()
        song = self.finished()
        self.assertEqual((song["status"], song["direction"]), ("ready", None))
        self.assertIn("Google is out of credit", song["steps"]["director"]["message"])
        self.assertEqual([section["label"] for section in song["sections"]], ["intro", "verse", "chorus"])

    def test_the_proposal_can_be_rewritten(self) -> None:
        self.upload()
        song = self.finished()
        direction = {key: value for key, value in song["direction"].items() if key != "is_outdated"}
        direction["story"] = "They meet in the city."
        direction["sections"][0]["shot_type"] = "dance"
        edit = {"run_id": song["run_id"], "direction": direction}
        saved = self.client.patch(SONG_URL, json=edit).json()["direction"]
        self.assertEqual((saved["story"], saved["sections"][0]["shot_type"]), ("They meet in the city.", "dance"))
        self.assertFalse(saved["is_outdated"])
        direction["sections"][0]["section_id"] = "unknown"
        self.assertEqual(self.client.patch(SONG_URL, json=edit).status_code, 400)

    def test_steps_can_be_chosen(self) -> None:
        self.upload()
        self.finished()
        self.client.post(f"{SONG_URL}/analyse", json={"steps": ["lyrics"], "language": ""})
        self.assertIsNone(self.finished()["language"])
        calls = [self.mocks[name].call_count for name in ("isolate_vocals", "analyse_structure", "transcribe_song")]
        self.assertEqual(calls, [1, 1, 2])
        self.assertEqual(self.client.post(f"{SONG_URL}/analyse", json={"steps": []}).status_code, 400)

    def test_replacing_the_song_stops_the_old_run_from_writing(self) -> None:
        release = threading.Event()

        def slow_then_fast(_url: str) -> dict:
            if self.mocks["analyse_structure"].call_count == 1:
                release.wait(10)
                return {**STRUCTURE, "bpm": 90, "beats": []}
            return STRUCTURE

        self.mocks["analyse_structure"].side_effect = slow_then_fast
        first = self.upload("Old lyrics").json()
        while self.mocks["analyse_structure"].call_count == 0:
            time.sleep(0.01)
        # Nothing else can change the song while it is being analysed.
        self.assertEqual(self.client.post(f"{SONG_URL}/analyse", json={}).status_code, 409)
        self.assertEqual(self.client.patch(SONG_URL, json={"run_id": first["run_id"], "bpm": 100}).status_code, 409)

        self.upload("New lyrics")
        new = self.finished()
        release.set()
        while songs.is_live(first["run_id"]):
            time.sleep(0.01)
        self.assertEqual(self.song(), new)
        self.assertEqual((new["bpm"], new["user_lyrics"]), (120, "New lyrics"))
        # The old run never reached its paid lyrics step.
        self.assertEqual(self.mocks["transcribe_song"].call_count, 1)

    def test_a_run_lost_to_a_restart_shows_as_stopped(self) -> None:
        self.upload()
        self.finished()
        row = self.supabase.tables["music_video_songs"][0]
        row.update(status="running", run_id=OTHER_PROJECT)
        row["steps"]["lyrics"] = {"status": "running", "message": None}
        song = self.song()
        self.assertEqual((song["status"], song["steps"]["lyrics"]["status"]), ("failed", "waiting"))
        self.assertIn("restarted", song["error_message"])
        self.client.post(f"{SONG_URL}/analyse", json={})
        self.assertEqual(self.finished()["status"], "ready")
        self.assertEqual(self.mocks["analyse_structure"].call_count, 1)

    def test_corrections_are_saved_and_confirmed(self) -> None:
        self.upload()
        run_id = self.finished()["run_id"]

        def save(**edits):
            return self.client.patch(SONG_URL, json={"run_id": run_id, **edits})

        saved = save(
            sections=[{"id": "a", "label": "intro", "start": 0}, {"id": "b", "label": "chorus", "start": 12}],
            bpm=100, beat_offset=0.6, confirmed=True,
        ).json()
        self.assertEqual([(s["id"], s["start"], s["end"]) for s in saved["sections"]], [("a", 0, 12), ("b", 12, 40)])
        self.assertEqual((saved["bpm"], saved["beats"][:3], saved["downbeats"][:2]), (100, [0, 0.6, 1.2], [0.6, 3.0]))
        self.assertIsNotNone(saved["confirmed_at"])

        # New lyrics are timed from the words already heard.
        saved = save(user_lyrics="Nakupenda sana\nWewe ni wangu").json()
        self.assertEqual([line["start"] for line in saved["lyric_lines"]], [11, 25])
        self.assertEqual(self.mocks["transcribe_song"].call_count, 1)

        saved = save(lyric_lines=[{"text": " Milele  nawe ", "start": 30, "end": 32, "timed": True}, {"text": " "}]).json()
        self.assertEqual([(line["text"], line["start"]) for line in saved["lyric_lines"]], [("Milele nawe", 30)])
        self.assertIsNotNone(saved["confirmed_at"])

        for bad in (
            {"lyric_lines": [{"text": "x", "start": 5, "end": 4}]}, {"lyric_lines": [{"text": "x", "start": 5}]},
            {"lyric_lines": [{"text": "x", "start": 5, "end": 99}]}, {"sections": [{"id": "a", "label": "dance", "start": 0}]},
            {"sections": []},
        ):
            self.assertEqual(save(**bad).status_code, 400, bad)
        self.assertEqual(save(bpm=0).status_code, 422)
        self.assertEqual(self.client.patch(SONG_URL, json={"run_id": "old", "bpm": 100}).status_code, 409)

    def test_missing_song_and_project(self) -> None:
        self.assertEqual(self.client.post(f"{SONG_URL}/analyse", json={}).status_code, 404)
        self.assertEqual(self.client.patch(SONG_URL, json={"run_id": "x", "bpm": 100}).status_code, 404)
        response = self.client.post(f"/api/music-video/{OTHER_PROJECT}/song", files={"file": ("a.mp3", b"x")})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get("/api/music-video/not-an-id").status_code, 422)

    def test_a_missing_migration_is_explained(self) -> None:
        error = RuntimeError("Could not find the table 'public.music_video_songs' in the schema cache (PGRST205)")
        with patch("services.song_analysis.require_supabase_client", side_effect=error):
            response = self.client.get(f"/api/music-video/{PROJECT}")
        self.assertEqual(response.status_code, 503)
        self.assertIn("20261215090000_music_video_songs.sql", response.json()["detail"])


class ReferenceApiTest(unittest.TestCase):
    def setUp(self) -> None:
        self.supabase = FakeSupabase()
        self.client = TestClient(app)
        base = "https://x.supabase.co/storage/v1/object/public"
        for target, value in {
            "services.song_analysis.require_supabase_client": lambda: self.supabase,
            "services.music_video_references.require_supabase_client": lambda: self.supabase,
            "services.music_video_references.upload_source_image": lambda _c, name, _t: f"{base}/output-images/{name}",
            "services.music_video_references.upload_source_video": lambda _c, name, _t: f"{base}/input-videos/{name}",
        }.items():
            patcher = patch(target, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def add(self, kind: str, name: str, content: bytes):
        return self.client.post(REFERENCES_URL, files={"file": (name, content)}, data={"kind": kind})

    def test_references_are_added_renamed_and_removed_with_their_file(self) -> None:
        from io import BytesIO

        from PIL import Image

        picture = BytesIO()
        Image.new("RGB", (8, 8)).save(picture, "PNG")
        artist = self.add("character", "lead_artist.png", picture.getvalue())
        self.assertEqual(artist.status_code, 200, artist.text)
        self.assertEqual((artist.json()["name"], artist.json()["kind"]), ("lead artist", "character"))
        dance = self.add("motion", "dance.mp4", b"video").json()
        listed = self.client.get(f"/api/music-video/{PROJECT}").json()["references"]
        self.assertEqual([reference["name"] for reference in listed], ["lead artist", "dance"])

        url = f"{REFERENCES_URL}/{artist.json()['id']}"
        self.assertEqual(self.client.patch(url, json={"name": " Amina "}).json()["name"], "Amina")
        self.assertEqual(self.client.patch(url, json={"name": " "}).status_code, 400)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.supabase.removed, [("output-images", ["reference.png"])])
        self.assertEqual(self.client.patch(url, json={"name": "Amina"}).status_code, 404)
        listed = self.client.get(f"/api/music-video/{PROJECT}").json()["references"]
        self.assertEqual([reference["id"] for reference in listed], [dance["id"]])

    def test_wrong_files_are_refused(self) -> None:
        self.assertEqual(self.add("character", "a.png", b"not a picture").status_code, 400)
        self.assertEqual(self.add("motion", "a.png", b"video").status_code, 400)
        self.assertEqual(self.add("style", "a.png", b"").status_code, 400)
        self.assertEqual(self.add("costume", "a.png", b"x").status_code, 422)


if __name__ == "__main__":
    unittest.main()
