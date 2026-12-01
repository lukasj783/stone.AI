import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from fake_supabase import FakeSupabase
from routers import video_generation
from schemas.video_generation import LipsyncModel
from services.wavespeed_service import WaveSpeedServiceError
from services.shot_lipsync import ShotLipsyncError, lipsync_shot, load_shot_voice_lines


def _db(**overrides) -> FakeSupabase:
    tables = {
        "shots": [
            {"id": "shot-1", "project_id": "p1", "scene_id": "scene-1",
             "metadata": {"source_block_ids": ["b2"], "character_ids": ["c-mara"]}},
            {"id": "shot-2", "project_id": "p1", "scene_id": "scene-2", "metadata": {}},
        ],
        "voice_lines": [
            {"id": "vl-1", "project_id": "p1", "scene_id": "scene-1", "script_block_id": "b1", "character_id": "c-jonas",
             "text": "Open the door.", "audio_asset_id": "a-1", "status": "complete", "sort_order": 0,
             "metadata": {"speaker": "JONAS"}},
            {"id": "vl-2", "project_id": "p1", "scene_id": "scene-1", "script_block_id": "b2", "character_id": "c-mara",
             "text": "Who's there?", "audio_asset_id": "a-2", "status": "complete", "sort_order": 1,
             "metadata": {"speaker": "MARA"}},
            {"id": "vl-3", "project_id": "p1", "scene_id": "scene-1", "script_block_id": "b3", "character_id": "c-mara",
             "text": "Nobody.", "audio_asset_id": "a-3", "status": "complete", "sort_order": 2,
             "metadata": {"speaker": "MARA"}},
            {"id": "vl-4", "project_id": "p1", "scene_id": "scene-1", "script_block_id": "b4", "character_id": "c-eli",
             "text": "Not voiced yet.", "audio_asset_id": None, "status": "queued", "sort_order": 3, "metadata": {}},
            {"id": "vl-other", "project_id": "p1", "scene_id": "scene-2", "script_block_id": "b9", "character_id": "c-eli",
             "text": "Another scene.", "audio_asset_id": "a-9", "status": "complete", "sort_order": 0, "metadata": {}},
        ],
        "assets": [
            {"id": "a-1", "project_id": "p1", "type": "audio", "url": "https://x/a1.mp3", "duration_seconds": 1.5, "metadata": {}},
            {"id": "a-2", "project_id": "p1", "type": "audio", "url": "https://x/a2.mp3", "duration_seconds": 2.0, "metadata": {}},
            {"id": "a-3", "project_id": "p1", "type": "audio", "url": "https://x/a3.mp3", "duration_seconds": 1.0, "metadata": {}},
            {"id": "a-9", "project_id": "p1", "type": "audio", "url": "https://x/a9.mp3", "duration_seconds": 1.0, "metadata": {}},
            {"id": "v-1", "project_id": "p1", "type": "video", "url": "https://x/shot1.mp4", "duration_seconds": 5, "metadata": {}},
        ],
        "asset_links": [
            {"id": "l-1", "project_id": "p1", "asset_id": "v-1", "target_type": "shot", "target_id": "shot-1",
             "role": "video", "created_at": "2026-11-30T10:00:00"},
        ],
    }
    tables.update(overrides)
    return FakeSupabase(**tables)


class ShotVoiceLinesTests(unittest.TestCase):
    """The picker lists the scene's voiced lines, the one spoken in the shot first."""

    def test_line_spoken_in_the_shot_comes_first_then_its_characters(self) -> None:
        lines = load_shot_voice_lines(_db(), "p1", "shot-1")
        self.assertEqual([(line["voice_line_id"], line["match"]) for line in lines],
                         [("vl-2", "spoken_in_shot"), ("vl-3", "character_in_shot"), ("vl-1", "scene")])
        self.assertEqual(lines[0]["speaker"], "MARA")
        self.assertEqual(lines[0]["audio_url"], "https://x/a2.mp3")
        self.assertEqual(lines[0]["duration_seconds"], 2.0)

    def test_lines_without_audio_and_other_scenes_are_left_out(self) -> None:
        ids = [line["voice_line_id"] for line in load_shot_voice_lines(_db(), "p1", "shot-1")]
        self.assertNotIn("vl-4", ids)
        self.assertNotIn("vl-other", ids)

    def test_unknown_shot_is_an_error(self) -> None:
        with self.assertRaises(ShotLipsyncError):
            load_shot_voice_lines(_db(), "p1", "missing")


class LipsyncShotTests(unittest.TestCase):
    def setUp(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def run_lipsync(self, video_url: str, audio_url: str) -> str:
        self.calls.append((video_url, audio_url))
        return f"https://x/lipsync-{len(self.calls)}.mp4"

    def test_synced_clip_becomes_the_shots_video(self) -> None:
        db = _db()
        result = lipsync_shot(db, "p1", "shot-1", "vl-2", self.run_lipsync)
        self.assertEqual(self.calls, [("https://x/shot1.mp4", "https://x/a2.mp3")])
        self.assertEqual(result["video_url"], "https://x/lipsync-1.mp4")
        asset = next(a for a in db.tables["assets"] if a["id"] == result["video_asset_id"])
        self.assertEqual(asset["type"], "video")
        self.assertEqual(asset["metadata"]["source_video_asset_id"], "v-1")
        self.assertEqual(asset["metadata"]["voice_line_id"], "vl-2")
        newest_link = max((l for l in db.tables["asset_links"] if l["target_id"] == "shot-1"), key=lambda l: l["created_at"])
        self.assertEqual((newest_link["asset_id"], newest_link["role"]), (result["video_asset_id"], "video"))

    def test_original_clip_is_kept(self) -> None:
        db = _db()
        lipsync_shot(db, "p1", "shot-1", "vl-2", self.run_lipsync)
        self.assertIn("v-1", [l["asset_id"] for l in db.tables["asset_links"] if l["target_id"] == "shot-1"])

    def test_syncing_again_starts_from_the_original_clip(self) -> None:
        db = _db()
        lipsync_shot(db, "p1", "shot-1", "vl-2", self.run_lipsync)
        lipsync_shot(db, "p1", "shot-1", "vl-3", self.run_lipsync)
        self.assertEqual(self.calls[1], ("https://x/shot1.mp4", "https://x/a3.mp3"))

    def test_line_from_another_scene_is_refused(self) -> None:
        with self.assertRaises(ShotLipsyncError):
            lipsync_shot(_db(), "p1", "shot-1", "vl-other", self.run_lipsync)
        self.assertEqual(self.calls, [])

    def test_line_without_audio_is_refused(self) -> None:
        with self.assertRaises(ShotLipsyncError):
            lipsync_shot(_db(), "p1", "shot-1", "vl-4", self.run_lipsync)

    def test_shot_without_a_video_is_refused(self) -> None:
        with self.assertRaises(ShotLipsyncError) as raised:
            lipsync_shot(_db(asset_links=[]), "p1", "shot-1", "vl-2", self.run_lipsync)
        self.assertIn("video", str(raised.exception))
        self.assertEqual(self.calls, [])


class ShotLipsyncEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        app = FastAPI()
        app.include_router(video_generation.router)
        self.client = TestClient(app)
        self.db = _db()
        patcher = patch.object(video_generation, "get_supabase_client", return_value=self.db)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_voice_lines_endpoint_lists_the_best_match_first(self) -> None:
        response = self.client.get("/api/video/shot-list/voice-lines", params={"project_id": "p1", "shot_id": "shot-1"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["lines"][0]["voice_line_id"], "vl-2")
        self.assertEqual(response.json()["lines"][0]["match"], "spoken_in_shot")

    def test_lipsync_endpoint_runs_the_video_to_video_model(self) -> None:
        with patch.object(video_generation, "synthesize_lipsync", return_value="https://x/synced.mp4") as run:
            response = self.client.post("/api/video/shot-list/lipsync",
                                        json={"project_id": "p1", "shot_id": "shot-1", "voice_line_id": "vl-2"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["video_url"], "https://x/synced.mp4")
        request = run.call_args.args[0]
        self.assertEqual(request.model, LipsyncModel.infinitetalk_video_to_video)
        self.assertEqual((request.video_url, request.audio_url), ("https://x/shot1.mp4", "https://x/a2.mp3"))

    def test_bad_line_is_a_400(self) -> None:
        with patch.object(video_generation, "synthesize_lipsync") as run:
            response = self.client.post("/api/video/shot-list/lipsync",
                                        json={"project_id": "p1", "shot_id": "shot-1", "voice_line_id": "vl-other"})
        self.assertEqual(response.status_code, 400)
        run.assert_not_called()

    def test_provider_failure_is_a_500_naming_lip_sync(self) -> None:
        with patch.object(video_generation, "synthesize_lipsync", side_effect=WaveSpeedServiceError("boom")):
            response = self.client.post("/api/video/shot-list/lipsync",
                                        json={"project_id": "p1", "shot_id": "shot-1", "voice_line_id": "vl-2"})
        self.assertEqual(response.status_code, 500)
        self.assertIn("lip sync", response.json()["detail"].lower())


if __name__ == "__main__":
    unittest.main()
