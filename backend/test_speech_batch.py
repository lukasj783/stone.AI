"""Generate speech for all scenes at once: batch rules, the per-line step, and the runners."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

import json
from pathlib import Path

import httpx

from fake_supabase import FakeSupabase
from services import elevenlabs_client
from services import storyboard_batch
from services import voice_generation as vg
from services.script_config import build_engine_config

FIXTURE = Path(__file__).parent / "test_fixtures" / "script_engine_config.json"
FILM = build_engine_config(json.loads(FIXTURE.read_text(encoding="utf-8"))).project_type("feature_film")

JOEL = {"id": "c-joel", "project_id": "p1", "name": "Joel", "tags": [], "metadata": {"tts": {"voice_id": "v-joel", "voice_name": "George"}}}
AMINA = {"id": "c-amina", "project_id": "p1", "name": "Amina", "tags": [], "metadata": {"tts": {"voice_id": "v-amina"}}}


def script_block(block_id: str, scene_id: str, content: str, order: int, character_id: str) -> dict:
    return {"id": block_id, "project_id": "p1", "scene_id": scene_id, "block_type": "dialogue", "content": content,
            "character_id": character_id, "sort_order": order, "metadata": {}}


def project_db() -> FakeSupabase:
    """Two scenes, three lines; b1 already has an up-to-date clip, b2 an outdated one."""
    return FakeSupabase(
        projects=[{"id": "p1", "project_type": "feature_film", "settings": {"audio": {"language_code": "sw"}}}],
        scenes=[
            {"id": "s2", "project_id": "p1", "title": "Two", "sort_order": 2, "is_leaf": True},
            {"id": "s1", "project_id": "p1", "title": "One", "sort_order": 1, "is_leaf": True},
            {"id": "s0", "project_id": "p1", "title": "Act", "sort_order": 0, "is_leaf": False},
        ],
        script_blocks=[
            script_block("b1", "s1", "Habari!", 1, "c-joel"),
            script_block("b2", "s1", "Nzuri.", 2, "c-amina"),
            script_block("b3", "s2", "Twende.", 1, "c-joel"),
        ],
        characters=[JOEL, AMINA],
        voice_lines=[
            {"id": "vl-1", "project_id": "p1", "scene_id": "s1", "script_block_id": "b1", "text": "Habari!",
             "audio_asset_id": "a-1", "status": "complete", "metadata": {"voice_id": "v-joel"}, "created_at": "t1"},
            {"id": "vl-2", "project_id": "p1", "scene_id": "s1", "script_block_id": "b2", "text": "Old words.",
             "audio_asset_id": "a-2", "status": "complete", "metadata": {"voice_id": "v-amina"}, "created_at": "t2"},
        ],
        assets=[
            {"id": "a-1", "url": "https://cdn/b1.mp3", "storage_path": "p1/s1/b1.mp3", "duration_seconds": 1},
            {"id": "a-2", "url": "https://cdn/b2.mp3", "storage_path": "p1/s1/b2.mp3", "duration_seconds": 1},
        ],
    )


SETTINGS = SimpleNamespace(
    elevenlabs_api_key="key", elevenlabs_model="eleven_v4", elevenlabs_output_format="mp3_44100_128",
    elevenlabs_max_concurrency=3, audio_storage_bucket="output-audio", storyboard_fallback=True,
)


class ProjectDbTestCase(unittest.TestCase):
    """Runs voice_generation against an in-memory project."""

    def setUp(self) -> None:
        self.db = project_db()
        context = SimpleNamespace(project=self.db.tables["projects"][0], type_config=FILM)
        self.patches = [
            patch.object(vg, "require_supabase_client", return_value=self.db),
            patch.object(vg, "get_settings", return_value=SETTINGS),
            patch.object(vg, "load_project_script_context", return_value=context),
        ]
        for item in self.patches:
            item.start()
        self.spoken: list[tuple[str, str]] = []

    def tearDown(self) -> None:
        for item in self.patches:
            item.stop()

    def fake_speech(self, **kwargs) -> bytes:
        self.spoken.append((kwargs["voice_id"], kwargs["text"]))
        return b"x" * 16_000


class ProjectLinesTests(ProjectDbTestCase):
    def test_every_scene_is_planned_in_script_order_with_its_clips(self) -> None:
        lines = vg.plan_project_lines("p1")
        self.assertEqual([line.block_id for line in lines], ["b1", "b2", "b3"])
        self.assertEqual([(line.audio_url is not None, line.is_stale) for line in lines],
                         [(True, False), (True, True), (False, False)])


class OverviewSceneTests(ProjectDbTestCase):
    """The Voices page's scene picker shows who speaks, voice progress and the scene's setting."""

    def test_each_scene_reports_speakers_clip_progress_and_setting(self) -> None:
        self.db.tables["scenes"][1].update({
            "location_type": "INT", "location": "Kiosk", "time_of_day": "day", "summary": "Joel greets Amina.",
        })
        scenes = {scene["id"]: scene for scene in vg.load_audio_overview("p1")["scenes"]}
        self.assertEqual(list(scenes), ["s1", "s2"])  # leaf scenes only, in script order
        one = scenes["s1"]
        self.assertEqual((one["line_count"], one["generated_count"], one["stale_count"]), (2, 2, 1))
        self.assertEqual(one["audio_seconds"], 2.0)
        self.assertEqual(one["speakers"], ["Joel", "Amina"])
        self.assertEqual((one["location_type"], one["location"], one["time_of_day"], one["summary"]),
                         ("INT", "Kiosk", "day", "Joel greets Amina."))
        two = scenes["s2"]
        self.assertEqual((two["generated_count"], two["stale_count"], two["audio_seconds"], two["speakers"]),
                         (0, 0, 0.0, ["Joel"]))
        self.assertIsNone(two["location"])


class OverviewCastTests(ProjectDbTestCase):
    """The voice picker suggests voices from each character's gender, age and voice profile."""

    def test_cast_members_carry_gender_age_and_their_edited_voice_profile(self) -> None:
        self.db.tables["characters"][0].update({
            "gender": "Male", "age": 62, "voice": {"tone": "gravelly", "accent": "Kenyan"},
            "metadata": {**JOEL["metadata"], "manual_overrides": {"voice.tone": "warm", "gender": "male"}},
        })
        self.db.tables["characters"][1].update({"gender": "  ", "age": "about 30"})
        cast = {member["character_id"]: member for member in vg.load_audio_overview("p1")["cast"]}
        joel = cast["c-joel"]
        self.assertEqual((joel["gender"], joel["age"]), ("male", 62))
        # Edits made on the Characters page win over what the script extraction found.
        self.assertEqual(joel["voice_profile"], {"tone": "warm", "accent": "Kenyan"})
        amina = cast["c-amina"]
        self.assertEqual((amina["gender"], amina["age"], amina["voice_profile"]), (None, None, {}))


class VoiceOneLineTests(ProjectDbTestCase):
    def test_a_line_is_spoken_saved_and_its_old_clip_replaced(self) -> None:
        with patch.object(vg, "synthesize_speech", side_effect=self.fake_speech):
            result = vg.voice_one_line("p1", "s1", "b2")
        self.assertEqual(result, {"outcome": "voiced", "characters": len("Nzuri.")})
        self.assertEqual(self.spoken, [("v-amina", "Nzuri.")])
        blocks = sorted(row["script_block_id"] for row in self.db.tables["voice_lines"])
        self.assertEqual(blocks, ["b1", "b2"])
        self.assertNotIn("vl-2", [row["id"] for row in self.db.tables["voice_lines"]])
        self.assertEqual(self.db.bucket.removed, ["p1/s1/b2.mp3"])

    def test_an_up_to_date_line_is_not_paid_for_twice(self) -> None:
        with patch.object(vg, "synthesize_speech", side_effect=self.fake_speech):
            result = vg.voice_one_line("p1", "s1", "b1")
        self.assertEqual(result, {"outcome": "up_to_date", "characters": 0})
        self.assertEqual(self.spoken, [])

    def test_a_line_removed_from_the_script_is_reported_gone(self) -> None:
        self.db.tables["script_blocks"] = [row for row in self.db.tables["script_blocks"] if row["id"] != "b3"]
        with patch.object(vg, "synthesize_speech", side_effect=self.fake_speech):
            result = vg.voice_one_line("p1", "s2", "b3")
        self.assertEqual(result, {"outcome": "gone", "characters": 0})
        self.assertEqual(self.spoken, [])

    def test_a_line_without_a_voice_fails_before_any_request(self) -> None:
        self.db.tables["characters"][1]["metadata"] = {}
        with patch.object(vg, "synthesize_speech", side_effect=self.fake_speech):
            with self.assertRaisesRegex(ValueError, "Amina"):
                vg.voice_one_line("p1", "s1", "b2")
        self.assertEqual(self.spoken, [])


def eleven_reply(status: int, body: dict) -> httpx.Response:
    request = httpx.Request("POST", "https://api.elevenlabs.io/v1/text-to-speech/v1")
    return httpx.Response(status, json=body, request=request)


class ElevenLabsFailureTests(unittest.TestCase):
    """A busy ElevenLabs is retried; an empty quota or a bad key stops the whole batch."""

    def failure_for(self, status: int, body: dict) -> elevenlabs_client.ElevenLabsError:
        with patch.object(elevenlabs_client.httpx, "post", return_value=eleven_reply(status, body)):
            with self.assertRaises(elevenlabs_client.ElevenLabsError) as caught:
                elevenlabs_client.synthesize_speech(
                    api_key="k", voice_id="v1", text="Hi", model_id="m", output_format="mp3_44100_128",
                )
        return caught.exception

    def test_too_many_concurrent_requests_is_retried(self) -> None:
        error = self.failure_for(429, {"detail": {"status": "too_many_concurrent_requests", "message": "Too many"}})
        self.assertEqual(error.status_code, 429)
        self.assertTrue(storyboard_batch.is_retryable(error))
        self.assertFalse(storyboard_batch.stops_batch(error))

    def test_empty_quota_stops_the_batch(self) -> None:
        error = self.failure_for(401, {"detail": {
            "status": "quota_exceeded",
            "message": "This request exceeds your quota of 10000. You have 9 credits remaining.",
        }})
        self.assertFalse(storyboard_batch.is_retryable(error))
        self.assertTrue(storyboard_batch.stops_batch(error))
        self.assertIn("out of credit", storyboard_batch.describe_failure(error))

    def test_rejected_key_stops_the_batch(self) -> None:
        error = self.failure_for(401, {"detail": {"status": "invalid_api_key", "message": "Invalid API key"}})
        self.assertTrue(storyboard_batch.stops_batch(error))

    def test_a_bad_request_is_neither_retried_nor_stops_the_batch(self) -> None:
        error = self.failure_for(400, {"detail": {"status": "voice_not_found", "message": "Voice not found"}})
        self.assertFalse(storyboard_batch.is_retryable(error))
        self.assertFalse(storyboard_batch.stops_batch(error))

    def test_lost_connection_is_retried(self) -> None:
        request = httpx.Request("POST", "https://api.elevenlabs.io/v1/text-to-speech/v1")
        with patch.object(elevenlabs_client.httpx, "post", side_effect=httpx.ConnectError("down", request=request)):
            with self.assertRaises(elevenlabs_client.ElevenLabsError) as caught:
                elevenlabs_client.synthesize_speech(
                    api_key="k", voice_id="v1", text="Hi", model_id="m", output_format="mp3_44100_128",
                )
        self.assertTrue(storyboard_batch.is_retryable(caught.exception))


class SubscriptionTests(unittest.TestCase):
    def test_remaining_characters_come_from_the_subscription(self) -> None:
        reply = httpx.Response(200, json={
            "tier": "starter", "character_count": 3957, "character_limit": 37939, "can_extend_character_limit": False,
        }, request=httpx.Request("GET", "https://api.elevenlabs.io/v1/user/subscription"))
        with patch.object(elevenlabs_client.httpx, "get", return_value=reply):
            quota = elevenlabs_client.get_quota(api_key="k")
        self.assertEqual(quota, elevenlabs_client.ElevenLabsQuota(
            tier="starter", used=3957, limit=37939, can_extend=False,
        ))
        self.assertEqual(quota.remaining, 37939 - 3957)


def quota(remaining: int) -> elevenlabs_client.ElevenLabsQuota:
    return elevenlabs_client.ElevenLabsQuota(tier="starter", used=1000, limit=1000 + remaining, can_extend=False)


def busy() -> elevenlabs_client.ElevenLabsError:
    return elevenlabs_client._failed(eleven_reply(429, {"detail": {"status": "too_many_concurrent_requests"}}))


def out_of_quota() -> elevenlabs_client.ElevenLabsError:
    return elevenlabs_client._failed(eleven_reply(401, {"detail": {"status": "quota_exceeded", "message": "No credits"}}))


class BatchTestCase(ProjectDbTestCase):
    """The batch service on the same in-memory project, with ElevenLabs' quota stubbed."""

    def setUp(self) -> None:
        super().setUp()
        from services import speech_batch

        self.batches = speech_batch
        self.quota = quota(10_000)
        more = [
            patch.object(speech_batch, "require_supabase_client", return_value=self.db),
            patch.object(speech_batch, "get_settings", return_value=SETTINGS),
            patch.object(speech_batch, "get_quota", side_effect=lambda **_: self.quota),
        ]
        for item in more:
            item.start()
        self.patches.extend(more)
        self.retries: list[float] = []

    def jobs(self) -> list[dict]:
        return self.db.tables.get("generation_jobs", [])

    def job_for(self, block_id: str) -> dict:
        return next(job for job in self.jobs() if job["settings"]["block_id"] == block_id)

    def start(self) -> str:
        batch_id, _ = self.batches.create_batch("p1", self.batches.RUNNER_LOCAL)
        return batch_id

    def run_step(self, block_id: str, attempt: int = 0, speech=None) -> None:
        with patch.object(vg, "synthesize_speech", side_effect=speech or self.fake_speech):
            self.batches.run_line_step(
                self.job_for(block_id)["id"], attempt, lambda _error, delay: self.retries.append(delay),
            )


class PreflightTests(BatchTestCase):
    def test_lines_with_current_clips_are_skipped(self) -> None:
        plan = self.batches.batch_preflight("p1")
        self.assertEqual((plan["total_lines"], plan["lines_to_voice"], plan["lines_skipped"]), (3, 2, 1))
        self.assertEqual(plan["scenes_to_voice"], 2)
        self.assertEqual(plan["estimated_characters"], len("Nzuri.") + len("Twende."))
        self.assertEqual(plan["missing_voices"], [])
        self.assertEqual(plan["concurrency"], 3)
        self.assertEqual(plan["quota_remaining"], 10_000)
        self.assertEqual(plan["quota_shortfall"], 0)

    def test_a_quota_too_small_for_the_script_is_reported(self) -> None:
        self.quota = quota(5)
        plan = self.batches.batch_preflight("p1")
        self.assertEqual(plan["quota_shortfall"], len("Nzuri.") + len("Twende.") - 5)

    def test_a_key_without_access_to_the_quota_still_gets_a_plan(self) -> None:
        with patch.object(self.batches, "get_quota", side_effect=out_of_quota()):
            plan = self.batches.batch_preflight("p1")
        self.assertIsNone(plan["quota_remaining"])
        self.assertEqual(plan["quota_shortfall"], 0)

    def test_speakers_without_a_voice_are_listed(self) -> None:
        self.db.tables["characters"][1]["metadata"] = {}
        self.assertEqual(self.batches.batch_preflight("p1")["missing_voices"], ["Amina"])


class CreateBatchTests(BatchTestCase):
    def test_one_queued_voice_job_per_line_to_voice_in_script_order(self) -> None:
        batch_id, job_ids = self.batches.create_batch("p1", self.batches.RUNNER_LOCAL)
        jobs = self.jobs()
        self.assertEqual(job_ids, [job["id"] for job in jobs])
        self.assertEqual([job["settings"]["block_id"] for job in jobs], ["b2", "b3"])
        self.assertEqual({(job["kind"], job["status"], job["speech_batch_id"]) for job in jobs}, {("voice", "queued", batch_id)})
        [batch] = self.db.tables["speech_batches"]
        self.assertEqual((batch["status"], batch["total_lines"], batch["settings"]["runner"]), ("queued", 2, "local"))

    def test_only_one_batch_runs_per_project(self) -> None:
        self.start()
        with self.assertRaisesRegex(self.batches.SpeechBatchError, "already"):
            self.start()

    def test_missing_voices_stop_the_batch_before_it_starts(self) -> None:
        self.db.tables["characters"][1]["metadata"] = {}
        with self.assertRaisesRegex(self.batches.SpeechBatchError, "Amina"):
            self.start()
        self.assertEqual(self.jobs(), [])

    def test_nothing_to_voice_is_refused(self) -> None:
        self.db.tables["script_blocks"] = [row for row in self.db.tables["script_blocks"] if row["id"] == "b1"]
        with self.assertRaisesRegex(self.batches.SpeechBatchError, "already"):
            self.start()


class LineStepTests(BatchTestCase):
    def test_a_voiced_line_completes_and_the_last_one_completes_the_batch(self) -> None:
        batch_id = self.start()
        self.run_step("b2")
        self.assertEqual(self.job_for("b2")["status"], "complete")
        self.assertEqual(self.job_for("b2")["settings"]["characters"], len("Nzuri."))
        self.assertEqual(self.batches.batch_status(batch_id, "p1")["status"], "running")
        self.run_step("b3")
        status = self.batches.batch_status(batch_id, "p1")
        self.assertEqual((status["status"], status["completed_lines"], status["characters_used"]),
                         ("complete", 2, len("Nzuri.") + len("Twende.")))

    def test_a_busy_elevenlabs_is_tried_again_later(self) -> None:
        self.start()
        self.run_step("b2", speech=busy())
        self.assertEqual(len(self.retries), 1)
        self.assertNotEqual(self.job_for("b2")["status"], "failed")

    def test_the_line_fails_once_its_retries_are_used_up(self) -> None:
        self.start()
        self.run_step("b2", attempt=self.batches.LINE_MAX_RETRIES, speech=busy())
        self.assertEqual(self.retries, [])
        self.assertEqual(self.job_for("b2")["status"], "failed")
        self.assertIn("too many requests", self.job_for("b2")["error_message"])

    def test_an_empty_quota_stops_every_remaining_line(self) -> None:
        batch_id = self.start()
        self.run_step("b2", speech=out_of_quota())
        self.assertEqual(self.job_for("b2")["status"], "failed")
        self.assertEqual(self.job_for("b3")["status"], "cancelled")
        status = self.batches.batch_status(batch_id, "p1")
        self.assertEqual(status["status"], "failed")
        self.assertIn("out of credit", status["error_message"])

    def test_one_bad_line_does_not_stop_the_others(self) -> None:
        batch_id = self.start()
        self.db.tables["characters"][1]["metadata"] = {}  # Amina lost her voice after the start
        self.run_step("b2")
        self.run_step("b3")
        status = self.batches.batch_status(batch_id, "p1")
        self.assertEqual((status["status"], status["completed_lines"], status["failed_lines"]), ("complete", 1, 1))
        self.assertEqual(status["failures"], [{"scene_id": "s1", "block_id": "b2", "message": vg.missing_voice_message(["Amina"])}])

    def test_a_stopped_line_is_not_spoken(self) -> None:
        batch_id = self.start()
        self.batches.cancel_batch(batch_id, "Stopped")
        self.run_step("b2")
        self.assertEqual(self.spoken, [])
        self.assertEqual(self.job_for("b2")["status"], "cancelled")


class RetryAndCancelTests(BatchTestCase):
    def test_retry_requeues_only_failed_and_stopped_lines(self) -> None:
        batch_id = self.start()
        self.run_step("b2", speech=out_of_quota())  # b2 failed, b3 cancelled
        job_ids = self.batches.retry_failed(batch_id, "p1", self.batches.RUNNER_LOCAL)
        self.assertEqual(sorted(job_ids), sorted(job["id"] for job in self.jobs()))
        self.assertEqual({job["status"] for job in self.jobs()}, {"queued"})
        self.assertEqual(self.db.tables["speech_batches"][0]["status"], "running")

    def test_a_running_batch_cannot_be_retried(self) -> None:
        batch_id = self.start()
        with self.assertRaisesRegex(self.batches.SpeechBatchError, "still running"):
            self.batches.retry_failed(batch_id, "p1", self.batches.RUNNER_LOCAL)

    def test_a_finished_batch_with_no_failures_has_nothing_to_retry(self) -> None:
        batch_id = self.start()
        self.run_step("b2")
        self.run_step("b3")
        with self.assertRaisesRegex(self.batches.SpeechBatchError, "nothing"):
            self.batches.retry_failed(batch_id, "p1", self.batches.RUNNER_LOCAL)

    def test_stopping_cancels_the_lines_not_yet_spoken(self) -> None:
        batch_id = self.start()
        self.run_step("b2")
        self.batches.cancel_batch(batch_id, "Stopped")
        self.assertEqual((self.job_for("b2")["status"], self.job_for("b3")["status"]), ("complete", "cancelled"))
        self.assertEqual(self.batches.batch_status(batch_id, "p1")["status"], "cancelled")


class RunnerChoiceTests(unittest.TestCase):
    def setUp(self) -> None:
        from services import speech_batch

        self.batches = speech_batch
        speech_batch._runner_cache = None

    def test_without_redis_the_batch_runs_inside_the_backend(self) -> None:
        with patch.object(self.batches, "_redis_reachable", return_value=False), \
                patch.object(self.batches, "get_settings", return_value=SETTINGS):
            self.assertEqual(self.batches.runner_for_new_work(), self.batches.RUNNER_LOCAL)

    def test_celery_is_used_when_a_speech_worker_listens(self) -> None:
        with patch.object(self.batches, "_redis_reachable", return_value=True), \
                patch.object(self.batches, "_speech_worker_running", return_value=True):
            self.assertEqual(self.batches.runner_for_new_work(), self.batches.RUNNER_CELERY)

    def test_with_the_fallback_off_a_missing_worker_is_an_error(self) -> None:
        no_fallback = SimpleNamespace(**{**vars(SETTINGS), "storyboard_fallback": False})
        with patch.object(self.batches, "_redis_reachable", return_value=False), \
                patch.object(self.batches, "get_settings", return_value=no_fallback):
            with self.assertRaises(self.batches.SpeechQueueUnavailable):
                self.batches.runner_for_new_work()


class LocalRunnerTests(unittest.TestCase):
    """The in-backend fallback: a thread pool sized to ElevenLabs' concurrency."""

    def runner(self, step, concurrency: int = 2):
        from services.speech_local_runner import LocalSpeechRunner

        return LocalSpeechRunner(step=step, concurrency=lambda: concurrency)

    def wait_until_idle(self, runner, batch_id: str) -> None:
        import time

        deadline = time.monotonic() + 5
        while runner.is_live(batch_id):
            self.assertLess(time.monotonic(), deadline, "the batch never finished")
            time.sleep(0.01)

    def test_every_line_runs_and_the_batch_is_live_until_the_last_one_ends(self) -> None:
        import threading

        release = threading.Event()
        ran: list[str] = []

        def step(job_id, attempt, retry_later):
            release.wait(5)
            ran.append(job_id)

        runner = self.runner(step)
        runner.start("batch", ["j1", "j2", "j3"])
        self.assertTrue(runner.is_live("batch"))
        release.set()
        self.wait_until_idle(runner, "batch")
        self.assertEqual(sorted(ran), ["j1", "j2", "j3"])

    def test_no_more_lines_run_at_once_than_the_concurrency_allows(self) -> None:
        import threading
        import time

        lock = threading.Lock()
        running, peak = [0], [0]

        def step(job_id, attempt, retry_later):
            with lock:
                running[0] += 1
                peak[0] = max(peak[0], running[0])
            time.sleep(0.03)
            with lock:
                running[0] -= 1

        runner = self.runner(step, concurrency=2)
        runner.start("batch", [f"j{n}" for n in range(8)])
        self.wait_until_idle(runner, "batch")
        self.assertEqual(peak[0], 2)

    def test_a_line_asked_to_retry_runs_again_with_the_next_attempt(self) -> None:
        attempts: list[int] = []

        def step(job_id, attempt, retry_later):
            attempts.append(attempt)
            if attempt == 0:
                retry_later(RuntimeError("busy"), 0.02)

        runner = self.runner(step)
        runner.start("batch", ["j1"])
        self.wait_until_idle(runner, "batch")
        self.assertEqual(attempts, [0, 1])

    def test_a_crashing_step_marks_its_line_failed(self) -> None:
        from services import speech_local_runner

        def step(job_id, attempt, retry_later):
            raise RuntimeError("database went away")

        runner = self.runner(step)
        with patch.object(speech_local_runner.batches, "set_job_failed") as set_failed:
            runner.start("batch", ["j1"])
            self.wait_until_idle(runner, "batch")
        set_failed.assert_called_once()
        self.assertIn("database went away", set_failed.call_args.args[1])


def batch_payload(runner: str = "local", status: str = "running") -> dict:
    return {
        "batch_id": "b1", "project_id": "p1", "status": status, "model": "eleven_v4", "error_message": None,
        "total_lines": 2, "completed_lines": 0, "failed_lines": 0, "cancelled_lines": 0, "characters_used": 0,
        "estimated_characters": 13, "runner": runner, "created_at": None, "completed_at": None,
        "scenes": [], "failures": [],
    }


class RouterTests(unittest.TestCase):
    def setUp(self) -> None:
        from routers import speech_batches as router

        self.router = router

    def test_without_redis_the_lines_run_inside_the_backend(self) -> None:
        r = self.router
        with patch.object(r.batches, "runner_for_new_work", return_value="local"), \
                patch.object(r.batches, "active_batch_id", return_value=None), \
                patch.object(r.batches, "create_batch", return_value=("b1", ["j1", "j2"])), \
                patch.object(r.batches, "batch_status", return_value=batch_payload()), \
                patch.object(r.local_runner, "is_live", return_value=True), \
                patch.object(r.local_runner, "start") as start:
            response = r._start("p1")
        start.assert_called_once_with("b1", ["j1", "j2"])
        self.assertEqual(response.runner, "local")

    def test_on_celery_each_line_is_its_own_task_in_script_order(self) -> None:
        from tasks import speech_tasks

        r = self.router
        with patch.object(speech_tasks.voice_speech_line, "delay") as delay:
            r._dispatch("celery", "b1", ["j1", "j2"])
        self.assertEqual([call.args for call in delay.call_args_list], [("j1",), ("j2",)])

    def test_when_redis_refuses_the_lines_the_batch_fails(self) -> None:
        from tasks import speech_tasks

        r = self.router
        with patch.object(speech_tasks.voice_speech_line, "delay", side_effect=ConnectionError("refused")), \
                patch.object(r.batches, "fail_batch") as fail:
            with self.assertRaises(r.batches.SpeechQueueUnavailable):
                r._dispatch("celery", "b1", ["j1"])
        fail.assert_called_once()

    def test_a_backend_batch_with_no_work_left_is_reported_stopped(self) -> None:
        r = self.router
        stopped = {**batch_payload(status="cancelled"), "error_message": r.INTERRUPTED_MESSAGE}
        with patch.object(r.batches, "batch_status", side_effect=[batch_payload(), stopped]), \
                patch.object(r.local_runner, "is_live", return_value=False), \
                patch.object(r.batches, "cancel_batch") as cancel:
            result = r._status("b1", "p1")
        cancel.assert_called_once_with("b1", r.INTERRUPTED_MESSAGE)
        self.assertEqual(result["status"], "cancelled")

    def test_a_celery_batch_is_not_judged_by_this_process(self) -> None:
        r = self.router
        with patch.object(r.batches, "batch_status", return_value=batch_payload(runner="celery")), \
                patch.object(r.local_runner, "is_live", return_value=False), \
                patch.object(r.batches, "cancel_batch") as cancel:
            r._status("b1", "p1")
        cancel.assert_not_called()

    def test_a_missing_migration_explains_which_sql_to_run(self) -> None:
        error = self.router._http_error(RuntimeError("relation \"public.speech_batches\" does not exist (42P01)"), "Starting")
        self.assertEqual(error.status_code, 503)
        self.assertIn("speech_batches.sql", error.detail)


if __name__ == "__main__":
    unittest.main()
