"""Rendering a music video's shots: the model for each, what it is sent, and never paying twice.

Nothing here calls WaveSpeed or the real database.
"""

import threading
import time
import unittest
from unittest.mock import patch

import requests
from fastapi.testclient import TestClient

from main import app
from routers.music_video import missing_migration_message
from services import music_video_render as render
from services import shot_methods as methods
from services import wavespeed_service
from services.wavespeed_service import UnconfirmedSubmissionError, WaveSpeedServiceError
from test_shot_plan import PROJECT, FakeDatabase, a_song

VIDEOS_URL = f"/api/music-video/{PROJECT}/videos"
LINES = a_song()["lyric_lines"]


def a_shot(**changes) -> dict:
    return {
        "id": "s1", "start": 0.0, "end": 4.0, "type": "performance", "description": "Asha sings on the beach.",
        "shot_size": "close-up", "camera_angle": "eye level", "camera_motion": "orbit", "characters": ["Asha"],
        "place": "Beach", "objects": [], "look_key": "k", **changes,
    }


class MethodTest(unittest.TestCase):
    def test_every_shot_gets_the_model_that_fits(self) -> None:
        def chosen(has_dance_video=False, lines=LINES, **changes) -> str:
            return methods.default_method(a_shot(**changes), lines, has_dance_video=has_dance_video)

        self.assertEqual(chosen(), "lip_sync")
        # Nobody sings from 6 to 10, nobody could see the lips, nobody is there.
        self.assertEqual(chosen(start=6.0, end=10.0), "animate")
        self.assertEqual(chosen(shot_size="wide shot"), "animate")
        self.assertEqual(chosen(characters=[]), "animate")
        # Lyrics without times can't say when it is sung.
        self.assertEqual(chosen(start=6.0, end=10.0, lines=[{"text": "La", "start": None, "end": None}]), "lip_sync")
        self.assertEqual(chosen(type="dance"), "animate")
        self.assertEqual(chosen(type="dance", has_dance_video=True), "dance")
        self.assertEqual(chosen(type="story", has_dance_video=True), "animate")

    def test_clips_are_whole_seconds_that_fill_the_shot(self) -> None:
        lengths = {0.5: 2, 2.0: 2, 2.004: 2, 2.4: 3, 14.6: 15}
        for length, seconds in lengths.items():
            self.assertEqual(methods.clip_seconds({"start": 10.0, "end": 10.0 + length}), seconds)

    def test_the_dance_follows_the_song_or_runs_on_and_repeats(self) -> None:
        self.assertEqual(methods.dance_offset(30.0, 4, 60.0), 30.0)
        self.assertEqual(methods.dance_offset(4.0, 4, 10.0), 4.0)
        self.assertEqual(methods.dance_offset(16.0, 4, 10.0), 4.0)
        self.assertEqual(methods.dance_offset(30.0, 4, 3.0), 0.0)

    def test_each_model_gets_its_own_parameters(self) -> None:
        shared = {"frame_url": "f", "prompt": "p", "seconds": 4, "resolution": "720p"}
        model, sent = methods.request_for("lip_sync", media_url="voice", **shared)
        self.assertEqual((model, sent), ("alibaba/happywan/talking-avatar", {
            "prompt": "p", "resolution": "720p", "image": "f", "audio": "voice",
        }))
        model, sent = methods.request_for("dance", media_url="moves", **shared)
        self.assertEqual((model, sent), ("alibaba/happywan/motion-control", {
            "prompt": "p", "resolution": "720p", "video": "moves", "reference_images": ["f"], "generate_audio": False,
        }))
        model, sent = methods.request_for("animate", **shared)
        self.assertEqual((model, sent), ("alibaba/happywan/image-to-video", {
            "prompt": "p", "resolution": "720p", "image": "f", "duration": 4, "generate_audio": False,
        }))

    def test_the_prompt_says_who_sings_and_how_the_camera_moves(self) -> None:
        prompt = methods.shot_prompt("lip_sync", a_shot(), "Warm light", 120.0)
        for part in ("Asha sings on the beach.", "Asha sings the words", "Camera: orbit.", "Look: Warm light"):
            self.assertIn(part, prompt)
        self.assertIn("120 beats per minute", methods.shot_prompt("animate", a_shot(type="dance"), "", 120.0))
        self.assertIn("doesn't move", methods.shot_prompt("animate", a_shot(camera_motion="static"), "", None))
        self.assertNotIn("Camera", methods.shot_prompt("dance", a_shot(type="dance"), "", None))


class SubmitTest(unittest.TestCase):
    def test_a_lost_connection_is_not_taken_for_a_refusal(self) -> None:
        with patch.dict("os.environ", {"WAVESPEED_API_KEY": "k"}):
            for lost in (requests.ReadTimeout(), requests.ConnectionError()):
                with patch.object(wavespeed_service.requests, "post", side_effect=lost) as post:
                    with self.assertRaises(UnconfirmedSubmissionError):
                        wavespeed_service.submit_prediction("m", {})
                    self.assertEqual(post.call_count, 1)
            refused = requests.Response()
            refused.status_code, refused._content = 402, b'{"code": 1407, "message": "insufficient credits"}'
            with patch.object(wavespeed_service.requests, "post", return_value=refused):
                with self.assertRaises(WaveSpeedServiceError) as caught:
                    wavespeed_service.submit_prediction("m", {})
            self.assertNotIsInstance(caught.exception, UnconfirmedSubmissionError)
            self.assertEqual(caught.exception.status, 402)

    def test_a_missing_table_names_the_migration_to_run(self) -> None:
        errors = {
            "relation \"public.video_generation_batches\" does not exist": "20261215100000_shot_videos.sql",
            "column generation_jobs.provider_result_url does not exist": "20261215100000_shot_videos.sql",
            "Could not find the table 'public.music_video_songs' in the schema cache": "20261215090000_music_video_songs.sql",
        }
        for text, file in errors.items():
            self.assertIn(file, missing_migration_message(RuntimeError(text)) or "")
        self.assertIsNone(missing_migration_message(RuntimeError("batch_id is wrong")))


class StampedDatabase(FakeDatabase):
    """Rows also get the time they were added, like in the real one."""

    def __init__(self) -> None:
        super().__init__()
        self.defaults["generation_jobs"] = {"provider_prediction_id": None, "provider_result_url": None, "error_message": None}

    def new_id(self) -> str:
        new = super().new_id()
        for table in ("generation_jobs", "asset_links"):
            self.defaults[table] = {**self.defaults.get(table, {}), "created_at": f"2026-12-15T10:{self.count:04d}"}
        return new


class RenderApiTest(unittest.TestCase):
    def setUp(self) -> None:
        self.database = StampedDatabase()
        self.sent: list[tuple[str, dict]] = []
        self.deleted: list[str] = []
        self.voices: list[tuple[float, float]] = []
        self.answers: list[Exception] = []
        self.outcome = {"status": "completed", "outputs": ["https://ws/out.mp4"]}
        # Closed while a test wants its jobs to wait at WaveSpeed.
        self.gate = threading.Event()
        self.gate.set()
        song = self.database.tables["music_video_songs"][0]
        song.update(audio_url="https://x/song.mp3", vocals_url="https://x/voice.mp3")
        self.database.tables["scenes"] = [{"id": "scene", "project_id": PROJECT, "title": "Verse 1"}]
        self.database.tables["shots"] = [
            self.row("a", a_shot()),
            self.row("b", a_shot(id="s2", type="story", start=4.0, end=8.5, description="Asha walks.")),
            self.row("c", a_shot(id="s3", type="dance", start=8.5, end=12.0, description="They dance.")),
        ]
        for shot in "abc":
            self.add_asset(shot, "storyboard", f"https://x/{shot}.png")
        for name, replacement in {
            "submit_prediction": self.submit, "get_prediction_result": self.result,
            "voice_clip": lambda _song, start, seconds: self.voices.append((start, seconds)) or b"wav",
            "dance_clip": lambda *_: b"mp4", "video_seconds": lambda _: 4.96, "_download_file_bytes": lambda url: url.encode(),
            "upload_source_audio": lambda *_: "https://x/cut.wav", "upload_source_video": lambda *_: "https://x/cut.mp4",
            "store_shot_video": lambda _content, _project, shot, _batch: (f"https://x/{shot}.mp4", "path"),
            "remove_stored_file": self.deleted.append, "POLL_SECONDS": 0.01, "SAVE_PAUSE_SECONDS": 0.0,
            "retry_delay_seconds": lambda _: 0.0, "renderer": render._Renderer(),
        }.items():
            self.patch(f"services.music_video_render.{name}", replacement)
        for module in ("music_video_render", "music_video_plan", "music_video_references", "music_video_storyboard", "storyboard_batch"):
            self.patch(f"services.{module}.require_supabase_client", lambda: self.database)
        self.patch("routers.video_generation.get_supabase_client", lambda: self.database)
        self.client = TestClient(app)

    def patch(self, target: str, replacement: object) -> None:
        patcher = patch(target, replacement)
        patcher.start()
        self.addCleanup(patcher.stop)

    def row(self, row_id: str, shot: dict) -> dict:
        return {
            # The API takes real ids only, so the letter becomes one.
            "id": self.shot_id(row_id), "project_id": PROJECT, "scene_id": "scene", "status": "complete",
            "metadata": {"planner": "song", "song_shot": shot},
        }

    @staticmethod
    def shot_id(letter: str) -> str:
        return f"0000000{letter}-0000-4000-8000-000000000000"

    def add_asset(self, letter: str, role: str, url: str) -> None:
        asset = self.database.table("assets").insert({"url": url, "metadata": {}, "duration_seconds": None}).execute().data[0]
        self.database.table("asset_links").insert({
            "project_id": PROJECT, "target_type": "shot", "target_id": self.shot_id(letter), "role": role, "asset_id": asset["id"],
        }).execute()

    def submit(self, model: str, payload: dict) -> tuple[str, str]:
        self.sent.append((model, payload))
        if self.answers:
            raise self.answers.pop(0)
        return "p", f"https://ws/{len(self.sent)}"

    def result(self, _url: str) -> dict:
        return self.outcome if self.gate.is_set() else {"status": "processing"}

    def state(self) -> dict[str, dict]:
        response = self.client.get(VIDEOS_URL)
        self.assertEqual(response.status_code, 200, response.text)
        return {shot["shot_id"][7]: shot for shot in response.json()["shots"]}

    def statuses(self) -> str:
        return " ".join(shot["status"] for shot in self.state().values())

    def start(self, *letters: str, **options):
        ids = {"shot_ids": [self.shot_id(letter) for letter in letters]} if letters else {}
        return self.client.post(VIDEOS_URL, json={**ids, **options})

    def wait(self, done) -> None:
        for _ in range(500):
            if done():
                return
            time.sleep(0.01)
        self.fail(f"Still waiting: {self.statuses()}")

    def finish(self) -> None:
        self.wait(lambda: all(batch["status"] not in render.ACTIVE for batch in self.database.tables["video_generation_batches"]))

    def test_every_shot_is_rendered_its_own_way_and_saved(self) -> None:
        shots = self.state()
        self.assertEqual([shot["method"] for shot in shots.values()], ["lip_sync", "animate", "animate"])
        self.assertEqual([shot["seconds"] for shot in shots.values()], [4, 5, 4])
        response = self.start(resolution="480p")
        self.assertEqual(response.status_code, 202, response.text)
        self.finish()
        shots = self.state()
        self.assertEqual(self.statuses(), "complete complete complete")
        self.assertEqual(shots["a"]["video_url"], f"https://x/{self.shot_id('a')}.mp4")
        sent = {payload["image"]: (model, payload) for model, payload in self.sent}
        self.assertEqual(sent["https://x/a.png"][1]["audio"], "https://x/cut.wav")
        self.assertEqual(self.voices, [(0.0, 4)])
        self.assertEqual(sent["https://x/b.png"][1]["duration"], 5)
        self.assertTrue(all(payload["resolution"] == "480p" for _, payload in self.sent))
        # The voice made for one shot isn't kept.
        self.assertEqual(self.deleted, ["https://x/cut.wav"])
        again = self.start()
        self.assertEqual(again.status_code, 400)
        self.assertIn("nothing to render", again.json()["detail"])
        self.assertEqual(len(self.sent), 3)

    def test_a_dance_video_is_used_for_dance_shots_and_choices_are_kept(self) -> None:
        url = f"{VIDEOS_URL}/{self.shot_id('b')}"
        refused = self.client.patch(url, json={"method": "dance"})
        self.assertEqual(refused.status_code, 400)
        self.database.tables["music_video_references"] = [
            {"id": "d1", "project_id": PROJECT, "kind": "motion", "name": "Steps", "url": "https://x/steps.mp4"},
        ]
        shots = {shot["shot_id"][7]: shot for shot in self.client.patch(url, json={"method": "lip_sync"}).json()["shots"]}
        self.assertEqual((shots["b"]["method"], shots["b"]["chosen_method"]), ("lip_sync", "lip_sync"))
        self.assertEqual((shots["c"]["method"], shots["c"]["dance_id"]), ("dance", "d1"))
        self.start("c")
        self.finish()
        model, payload = self.sent[0]
        self.assertEqual((model, payload["video"]), ("alibaba/happywan/motion-control", "https://x/cut.mp4"))

    def test_a_video_that_no_longer_fits_is_rendered_again(self) -> None:
        self.start("a", "b")
        self.finish()
        rows = {row["id"][7]: row for row in self.database.tables["shots"]}
        rows["a"]["metadata"]["song_shot"].update(start=1.0)
        # Within the rendered 5 seconds, and not sung: still fine at another time.
        rows["b"]["metadata"]["song_shot"].update(start=5.0, end=9.9)
        shots = self.state()
        self.assertEqual([shots[letter]["status"] for letter in "ab"], ["outdated", "complete"])
        self.assertIn("lips no longer match", shots["a"]["message"])
        rows["b"]["metadata"]["song_shot"].update(end=10.5)
        self.assertIn("longer now", self.state()["b"]["message"])
        self.add_asset("a", "storyboard", "https://x/new.png")
        rows["a"]["metadata"]["song_shot"].update(start=0.0)
        self.assertIn("frame changed", self.state()["a"]["message"])

    def test_only_one_render_at_a_time_and_waiting_shots_can_be_stopped(self) -> None:
        self.gate.clear()
        with patch.dict("os.environ", {"SHOT_RENDER_CONCURRENCY": "1"}):
            self.start()
            self.wait(lambda: len(self.sent) == 1)
            self.assertEqual(self.statuses(), "rendering queued queued")
            self.assertEqual(self.start("b").status_code, 409)
            stopped = self.client.post(f"{VIDEOS_URL}/stop").json()["shots"]
        self.assertEqual([shot["status"] for shot in stopped], ["rendering", "ready", "ready"])
        self.gate.set()
        self.finish()
        self.assertEqual((self.statuses(), len(self.sent)), ("complete ready ready", 1))

    def test_after_a_restart_sent_jobs_go_on_and_waiting_ones_stop(self) -> None:
        self.gate.clear()
        with patch.dict("os.environ", {"SHOT_RENDER_CONCURRENCY": "1"}):
            self.start()
            self.wait(lambda: any(job["provider_result_url"] for job in self.database.tables["generation_jobs"]))
            # A new process that knows nothing, while the old one's threads are gone.
            old, render.renderer = render.renderer, render._Renderer()
            with patch.object(old, "_jobs"):
                shots = self.state()
                self.assertEqual([shot["status"] for shot in shots.values()], ["rendering", "failed", "failed"])
                self.assertIn("wasn't made or charged", shots["b"]["message"])
                self.gate.set()
                self.finish()
        self.assertEqual(self.state()["a"]["status"], "complete")
        self.assertEqual(len(self.sent), 1)

    def test_a_batch_left_open_without_jobs_is_closed(self) -> None:
        self.database.tables["video_generation_batches"] = [
            {"id": "lost", "project_id": PROJECT, "status": "running", "settings": {"runner": "song"}},
        ]
        self.state()
        self.assertEqual(self.database.tables["video_generation_batches"][0]["status"], "cancelled")

    def test_without_credit_the_rest_is_not_tried(self) -> None:
        self.answers = [WaveSpeedServiceError("x", status=402, code=1407, provider_message="insufficient credits")]
        with patch.dict("os.environ", {"SHOT_RENDER_CONCURRENCY": "1"}):
            self.start()
            self.finish()
        self.assertEqual((self.statuses(), len(self.sent)), ("failed failed failed", 1))
        self.assertIn("out of credit", self.state()["c"]["message"])

    def test_a_busy_provider_is_asked_again_but_an_unclear_answer_never_is(self) -> None:
        self.answers = [WaveSpeedServiceError("busy", status=429)]
        self.start("b")
        self.finish()
        self.assertEqual((self.state()["b"]["status"], len(self.sent)), ("complete", 2))
        self.answers = [UnconfirmedSubmissionError("WaveSpeed may be making it anyway.")]
        self.start("c")
        self.finish()
        shot = self.state()["c"]
        self.assertEqual((shot["status"], shot["message"], len(self.sent)), ("failed", "WaveSpeed may be making it anyway.", 3))

    def test_the_shot_lists_retry_renders_failed_shots_again(self) -> None:
        self.outcome = {"status": "failed", "error": "The face isn't visible"}
        self.start("a")
        self.finish()
        self.assertIn("face isn't visible", self.state()["a"]["message"])
        self.outcome = {"status": "completed", "outputs": ["https://ws/out.mp4"]}
        batch = self.database.tables["video_generation_batches"][0]
        with patch("routers.video_generation._batch_response", side_effect=self.batch_answer):
            response = self.client.post(f"/api/video/shot-batches/{batch['id']}/retry-failed", json={"project_id": PROJECT})
        self.assertEqual(response.status_code, 202, response.text)
        self.finish()
        self.assertEqual(self.state()["a"]["status"], "complete")

    def batch_answer(self, project_id: str, batch_id: str):
        from schemas.video_generation import ShotVideoBatchResponse
        batch = next(row for row in self.database.tables["video_generation_batches"] if row["id"] == batch_id)
        return ShotVideoBatchResponse(
            batch_id=batch_id, project_id=project_id, status=batch["status"], total_jobs=1, completed_jobs=0,
            failed_jobs=0, settings=batch["settings"], jobs=[],
        )

    def test_shots_without_a_frame_have_to_be_drawn_first(self) -> None:
        links = self.database.tables["asset_links"]
        self.database.tables["asset_links"] = [link for link in links if link["target_id"] != self.shot_id("b")]
        self.assertEqual(self.state()["b"]["status"], "no_frame")
        refused = self.start("b")
        self.assertEqual(refused.status_code, 400)
        self.assertIn("frame of shot 2", refused.json()["detail"])
        self.start()
        self.finish()
        self.assertEqual((self.statuses(), len(self.sent)), ("complete no_frame complete", 2))


if __name__ == "__main__":
    unittest.main()
