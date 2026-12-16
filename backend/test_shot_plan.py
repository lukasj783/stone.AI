"""The song's shot plan: cutting, reading the model's answer, editing, and making scenes of it.

Nothing here calls a model or the real database.
"""

import json
import re
import time
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app
from routers.video_generation import _shot_clip_seconds, shot_timeline_clips
from services import music_video_plan as plans
from services import music_video_storyboard as boards
from services import shot_cuts
from services import storyboard_generation as storyboards
from services.gemini_client import GeminiError
from services.music_video_planner import ShotPlanError, planner_prompt, read_plan, sung_in
from services.project_visual_style import DEFAULT_VISUAL_STYLE
from services.shot_cuts import MAX_SHOT_SECONDS, MAX_SHOTS, check_shot_times, cut_song
from services.song_sections import beat_grid, section_names

PROJECT = "6b1f2c1e-0000-4000-8000-000000000001"
PLAN_URL = f"/api/music-video/{PROJECT}/plan"


def a_song(**changes) -> dict:
    """40 seconds at 120 BPM: a quiet verse and a loud chorus."""
    beats, downbeats = beat_grid(120, 0, 40)
    return {
        "project_id": PROJECT, "run_id": "run-1", "status": "ready", "confirmed_at": "2026-12-15T09:00:00+00:00",
        "duration": 40.0, "bpm": 120.0, "beats": beats, "downbeats": downbeats, "energy": [0.1] * 16 + [0.9] * 24,
        "sections": [
            {"id": "v", "label": "verse", "start": 0.0, "end": 16.0}, {"id": "c", "label": "chorus", "start": 16.0, "end": 40.0},
        ],
        "lyric_lines": [
            {"text": "Nakupenda sana", "section": None, "start": 1.0, "end": 3.0, "timed": True},
            {"text": "Wewe ni wangu", "section": None, "start": 17.0, "end": 21.0, "timed": True},
        ],
        "direction": None, **changes,
    }


def an_answer(count: int, **changes) -> str:
    return json.dumps({
        "concept": "A walk home.", "look": "Golden light.",
        "characters": [{"name": "Asha", "role": "main", "description": "25, yellow dress"}],
        "places": [{"name": "Beach", "description": "White sand at sunset"}, {"name": "Street", "description": "Night"}],
        "objects": [{"name": "Guitar", "description": "Old and brown"}],
        "shots": [{
            "number": number, "type": "performance", "description": f"Asha sings, take {number}.", "shot_size": "close-up",
            "camera_angle": "low angle", "camera_motion": "orbit", "characters": ["asha"], "place": "beach", "objects": ["Guitar"],
        } for number in range(1, count + 1)],
        **changes,
    })


class CutTest(unittest.TestCase):
    def test_shots_cover_the_song_on_its_bars_and_loud_parts_are_cut_faster(self) -> None:
        song = a_song()
        shots = cut_song(song, "balanced")
        self.assertEqual((shots[0]["start"], shots[-1]["end"]), (0.0, 40.0))
        self.assertTrue(all(one["end"] == two["start"] for one, two in zip(shots, shots[1:], strict=False)))
        self.assertTrue(all(shot["start"] in song["downbeats"] for shot in shots))
        self.assertIn(16.0, [shot["start"] for shot in shots])
        verse = [shot["end"] - shot["start"] for shot in shots if shot["start"] < 16]
        chorus = [shot["end"] - shot["start"] for shot in shots if shot["start"] >= 16]
        self.assertGreater(min(verse), max(chorus))
        self.assertGreater(len(cut_song(song, "fast")), len(cut_song(song, "calm")))

    def test_songs_without_a_beat_or_with_a_gap_still_get_usable_shots(self) -> None:
        for beats in ([], [0.5 * index for index in range(8)]):
            shots = cut_song(a_song(beats=beats, downbeats=[]), "calm")
            lengths = [shot["end"] - shot["start"] for shot in shots]
            self.assertLessEqual(max(lengths), MAX_SHOT_SECONDS)
            self.assertGreaterEqual(min(lengths), 1.5)

    def test_bars_are_counted_from_where_the_section_starts(self) -> None:
        # The chorus begins half a bar after a bar line of the verse.
        beats, _ = beat_grid(120, 0, 40)
        song = a_song(beats=beats, downbeats=[0.0, 2.0, 17.0, 19.0, 21.0])
        song["sections"][0]["end"] = song["sections"][1]["start"] = 17.0
        chorus = [shot["start"] for shot in cut_song(song, "balanced") if shot["start"] >= 17]
        self.assertEqual(chorus[:2], [17.0, 19.0])

    def test_a_long_fast_song_stays_within_what_can_be_planned(self) -> None:
        beats, downbeats = beat_grid(174, 0.2, 900)
        song = a_song(duration=900.0, beats=beats, downbeats=downbeats, energy=[0.5] * 900, sections=[
            {"id": str(index), "label": "part", "start": index * 60.0, "end": index * 60.0 + 60} for index in range(15)
        ])
        shots = cut_song(song, "fast")
        self.assertLessEqual(len(shots), MAX_SHOTS)
        self.assertLessEqual(max(shot["end"] - shot["start"] for shot in shots), MAX_SHOT_SECONDS)

    def test_edited_times_are_checked(self) -> None:
        shots = check_shot_times([{"id": "b", "start": 6}, {"id": "a", "start": 1}], 12)
        self.assertEqual([(shot["id"], shot["start"], shot["end"]) for shot in shots], [("a", 0.0, 6.0), ("b", 6.0, 12.0)])
        with self.assertRaisesRegex(ValueError, "Shot 1 would be 16.0 seconds"):
            check_shot_times([{"id": "a", "start": 0}, {"id": "b", "start": 16}], 20)
        with self.assertRaisesRegex(ValueError, "shorter than half a second"):
            check_shot_times([{"id": "a", "start": 0}, {"id": "b", "start": 0.2}], 10)


class PlannerTest(unittest.TestCase):
    def test_the_model_reads_the_lyrics_under_each_shot_and_what_the_user_has(self) -> None:
        song = a_song(direction={"story": "Two friends.", "look": "Warm.", "summary": "", "mood": "", "sections": [
            {"section_id": "c", "idea": "Everyone dances.", "shot_type": "dance"},
        ]})
        shots = cut_song(song, "balanced")
        known = {"characters": [("Asha", "singer")], "places": [], "objects": []}
        prompt = planner_prompt(song, shots, known, "Make it at the beach")
        self.assertIn("[Verse, quiet]\n1. ", prompt)
        self.assertIn("[Chorus, loud] Idea (dance): Everyone dances.", prompt)
        self.assertIn('sung: "Nakupenda sana"', prompt)
        self.assertIn("- Asha: singer", prompt)
        self.assertIn("Make it at the beach", prompt)
        self.assertIn(f"Fill every shot from 1 to {len(shots)}", prompt)
        # A line that carries on over cuts is heard in every shot it reaches (17 to 21 s, cut at 18 and 20).
        crossing = [shot for shot in shots if "Wewe ni wangu" in sung_in(shot, song["lyric_lines"])]
        self.assertEqual([shot["start"] for shot in crossing], [16.0, 18.0, 20.0])

    def test_the_answer_only_names_what_the_plan_has_and_never_moves_a_cut(self) -> None:
        shots = cut_song(a_song(), "balanced")
        answer = json.loads(an_answer(len(shots)))
        answer["shots"][1].update(start=99, characters=["ASHA", "Somebody"], place="Moon", shot_size="huge", type="opera")
        del answer["shots"][3]
        plan = read_plan(f"```json\n{json.dumps(answer)}\n```", shots)
        self.assertEqual([(shot["id"], shot["start"]) for shot in plan["shots"]], [(shot["id"], shot["start"]) for shot in shots])
        second = plan["shots"][1]
        self.assertEqual((second["characters"], second["place"]), (["Asha"], "Beach"))
        self.assertEqual((second["shot_size"], second["type"]), ("medium shot", "story"))
        # A skipped shot keeps its time and waits for the user to describe it.
        self.assertEqual((plan["shots"][3]["description"], plan["shots"][3]["place"]), ("", "Beach"))

    def test_half_a_plan_and_nonsense_are_refused(self) -> None:
        shots = cut_song(a_song(), "balanced")
        with self.assertRaisesRegex(ShotPlanError, "incomplete"):
            read_plan(an_answer(2), shots)
        for answer in ("Sorry, I can't.", "[1, 2]"):
            with self.assertRaisesRegex(ShotPlanError, "couldn't be read"):
                read_plan(answer, shots)

    def test_sections_are_numbered_like_on_the_page(self) -> None:
        labels = ["verse", "pre-chorus", "verse"]
        self.assertEqual(section_names([{"label": label} for label in labels]), ["Verse 1", "Pre-chorus", "Verse 2"])


class FakeQuery:
    def __init__(self, database: "FakeDatabase", table: str) -> None:
        self.database, self.table_name, self.rows = database, table, database.tables.setdefault(table, [])
        self.filters, self.window, self.action, self.values = [], slice(None), "select", {}

    def select(self, *_): return self
    def order(self, *_, **__): return self

    def limit(self, count):
        self.window = slice(count)
        return self

    def range(self, first, last):
        self.window = slice(first, last + 1)
        return self

    def eq(self, column, value):
        self.filters.append(lambda row: row.get(column) == value)
        return self

    def in_(self, column, values):
        self.filters.append(lambda row: row.get(column) in values)
        return self

    def update(self, values):
        self.action, self.values = "update", values
        return self

    def insert(self, values):
        self.action, self.values = "insert", values
        return self

    def delete(self):
        self.action = "delete"
        return self

    def execute(self):
        if self.action == "insert":
            many = self.values if isinstance(self.values, list) else [self.values]
            found = [{"id": self.database.new_id(), **self.database.defaults.get(self.table_name, {}), **deepcopy(row)} for row in many]
            self.rows.extend(found)
            return SimpleNamespace(data=deepcopy(found))
        found = [row for row in self.rows if all(matches(row) for matches in self.filters)]
        if self.action == "update":
            self.database.updates.append(self.table_name)
            for row in found:
                row.update(deepcopy(self.values))
        elif self.action == "delete":
            for row in found:
                self.rows.remove(row)
                if self.table_name == "scenes":  # on delete cascade
                    self.database.tables["shots"] = [
                        shot for shot in self.database.tables.get("shots", []) if shot["scene_id"] != row["id"]
                    ]
        else:
            found = found[self.window]
        return SimpleNamespace(data=deepcopy(found))


class FakeDatabase:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict]] = {"music_video_songs": [a_song()], "shots": [], "scenes": []}
        self.defaults = {
            "music_video_plans": {
                "error_message": None, "concept": "", "look": "", "characters": [], "places": [], "objects": [],
                "shots": [], "based_on": "", "applied_at": None, "is_changed": False,
            },
        }
        self.updates: list[str] = []
        self.count = 0

    def new_id(self) -> str:
        self.count += 1
        return f"id-{self.count:04d}"

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self, name)


class PlanApiTest(unittest.TestCase):
    def setUp(self) -> None:
        self.database = FakeDatabase()
        self.prompts: list[str] = []
        self.answer = an_answer
        type_config = SimpleNamespace(leaf_unit=SimpleNamespace(key="segment", label="Segment"))
        for target, replacement in {
            "services.music_video_plan.require_supabase_client": lambda: self.database,
            "services.music_video_references.require_supabase_client": lambda: self.database,
            "services.music_video_storyboard.require_supabase_client": lambda: self.database,
            "services.music_video_render.require_supabase_client": lambda: self.database,
            "services.storyboard_generation.require_supabase_client": lambda: self.database,
            "services.storyboard_batch.require_supabase_client": lambda: self.database,
            "services.music_video_planner.run_gemini": self.run_model,
            "services.music_video_storyboard.load_project_script_context": lambda _: SimpleNamespace(type_config=type_config),
            "services.storyboard_generation.load_project_script_context": lambda _: SimpleNamespace(type_config=type_config),
            "services.music_video_storyboard.load_project_visual_style": lambda *_: DEFAULT_VISUAL_STYLE,
            "services.music_video_storyboard._download_file_bytes": lambda _: b"picture",
            "services.music_video_storyboard.upload_source_image": lambda *_: "https://x/copy.png",
            "services.music_video_storyboard.upload_entity_reference": lambda *_: {},
            "routers.music_video.compile_project_script": lambda _: None,
            "routers.music_video.save_compiled_script": lambda _: None,
        }.items():
            patcher = patch(target, replacement)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = TestClient(app)

    def run_model(self, prompt: str, **_) -> str:
        self.prompts.append(prompt)
        count = int(re.search(r"Fill every shot from 1 to (\d+)", prompt).group(1))
        return self.answer(count)

    def plan(self, **options) -> dict:
        response = self.client.post(PLAN_URL, json=options)
        self.assertEqual(response.status_code, 200, response.text)
        for _ in range(200):
            plan = self.client.get(PLAN_URL).json()["plan"]
            if plan["status"] != "running":
                return plan
            time.sleep(0.01)
        self.fail("The plan never finished")

    def save(self, plan: dict, **edits):
        return self.client.patch(PLAN_URL, json={"plan_id": plan["plan_id"], **edits})

    def apply(self, plan: dict, confirmed: bool = False) -> dict:
        response = self.client.post(f"{PLAN_URL}/apply", json={"plan_id": plan["plan_id"], "confirmed": confirmed})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def draw(self, shot_row: dict) -> None:
        """What rendering a frame leaves behind."""
        self.database.table("asset_links").insert({
            "project_id": PROJECT, "target_type": "shot", "target_id": shot_row["id"], "role": "storyboard", "asset_id": "a",
        }).execute()

    @property
    def shots(self) -> list[dict]:
        return sorted(self.database.tables["shots"], key=lambda row: row["metadata"]["song_shot"]["start"])

    def test_a_song_is_planned_and_the_plan_can_be_edited(self) -> None:
        self.assertIsNone(self.client.get(PLAN_URL).json()["plan"])
        plan = self.plan(pacing="fast", note="At night")
        self.assertEqual((plan["status"], plan["pacing"], plan["note"]), ("ready", "fast", "At night"))
        self.assertFalse(plan["is_outdated"])
        self.assertTrue(plan["is_changed"])
        self.assertIn("At night", self.prompts[0])

        # Joining the first two shots, and taking the guitar out of the video.
        shots = [plan["shots"][0], *plan["shots"][2:]]
        saved = self.save(plan, shots=shots, objects=[]).json()
        self.assertEqual(saved["shots"][0]["end"], plan["shots"][1]["end"])
        self.assertTrue(all(shot["objects"] == [] for shot in saved["shots"]))
        too_long = self.save(plan, shots=[shots[0], shots[-1]])
        self.assertEqual(too_long.status_code, 400)
        self.assertIn("seconds long", too_long.json()["detail"])

        self.database.tables["music_video_songs"][0]["sections"][1]["label"] = "bridge"
        self.assertTrue(self.client.get(PLAN_URL).json()["plan"]["is_outdated"])
        self.assertEqual(self.save({"plan_id": "another"}, look="x").status_code, 409)

    def test_a_failed_plan_keeps_the_one_before(self) -> None:
        first = self.plan()
        with patch("services.music_video_planner.run_gemini", side_effect=GeminiError("Gemini prediction timed out")):
            second = self.plan()
        self.assertEqual(second["status"], "failed")
        self.assertIn("timed out", second["error_message"])
        self.assertEqual(second["shots"], first["shots"])

    def test_only_a_confirmed_song_is_planned_and_nothing_is_asked_twice(self) -> None:
        song = self.database.tables["music_video_songs"][0]
        song["confirmed_at"] = None
        refused = self.client.post(PLAN_URL, json={})
        self.assertEqual(refused.status_code, 400)
        self.assertIn("Confirm the song map", refused.json()["detail"])
        self.assertEqual(self.prompts, [])
        song["confirmed_at"] = "2026-12-15T09:00:00+00:00"
        plan = self.plan()
        with patch.object(plans, "is_live", lambda _: True):
            self.database.tables["music_video_plans"][0]["status"] = "running"
            self.assertEqual(self.client.post(PLAN_URL, json={}).status_code, 409)
            self.assertEqual(self.save(plan, look="x").status_code, 409)
        # A run lost to a restart can be started again.
        self.assertIn("restarted", self.client.get(PLAN_URL).json()["plan"]["error_message"])

    def test_applying_makes_the_cast_scenes_and_shots(self) -> None:
        self.database.tables["characters"] = [{"id": "asha", "project_id": PROJECT, "name": "ASHA", "appearance": "my own words"}]
        self.database.tables["music_video_references"] = [
            {"id": "r", "project_id": PROJECT, "kind": "character", "name": "asha", "url": "https://x/a.jpg"},
        ]
        plan = self.plan()
        result = self.apply(plan)
        self.assertEqual((result["applied"], result["scenes"], result["shots"]), (True, 2, len(plan["shots"])))
        self.assertFalse(result["plan"]["is_changed"])
        self.assertIsNotNone(result["plan"]["applied_at"])

        characters = self.database.tables["characters"]
        self.assertEqual([(row["name"], row["appearance"]) for row in characters], [("ASHA", "my own words")])
        self.assertIsNotNone(characters[0]["primary_asset_id"])
        self.assertEqual([row["name"] for row in self.database.tables["environments"]], ["Beach", "Street"])
        scenes = self.database.tables["scenes"]
        self.assertEqual([(s["title"], s["slugline_raw"], s["unit_type"], s["duration_seconds"]) for s in scenes], [
            ("Verse", "VERSE - BEACH", "segment", 16.0), ("Chorus", "CHORUS - BEACH", "segment", 24.0),
        ])
        self.assertEqual([row["duration_seconds"] for row in self.shots], [s["end"] - s["start"] for s in plan["shots"]])
        self.assertEqual(self.shots[0]["camera_angle"], "close-up, low angle")
        blocks = self.database.tables["script_blocks"]
        self.assertEqual([b["block_type"] for b in blocks][:2], ["lyric", "performance"])
        # The line sung over a cut is written once.
        self.assertEqual(sum(b["content"] == "Wewe ni wangu" for b in blocks), 1)

    def test_applying_again_keeps_the_frames_that_still_fit(self) -> None:
        plan = self.plan()
        self.apply(plan)
        for row in self.shots:
            self.draw(row)
        ids = [row["id"] for row in self.shots]

        # Nothing changed: nothing is written to a shot.
        self.database.updates.clear()
        self.assertTrue(self.apply(plan)["applied"])
        self.assertNotIn("shots", self.database.updates)

        # Moving a cut keeps every frame.
        shots = deepcopy(plan["shots"])
        shots[1]["start"] -= 1
        plan = self.save(plan, shots=shots).json()
        moved = self.apply(plan)
        self.assertEqual((moved["applied"], moved["frames_removed"]), (True, 0))
        self.assertEqual([row["id"] for row in self.shots], ids)

        # Another picture in one shot, and one shot less: asked about first.
        shots = deepcopy(plan["shots"])
        shots[1]["description"] = "Asha walks away."
        plan = self.save(plan, shots=[*shots[:3], *shots[4:]]).json()
        asked = self.apply(plan)
        self.assertEqual((asked["applied"], asked["frames_removed"]), (False, 2))
        self.assertEqual(len(self.shots), len(ids))
        self.assertTrue(self.apply(plan, confirmed=True)["applied"])
        self.assertEqual([row["id"] for row in self.shots], [*ids[:3], *ids[4:]])
        self.assertEqual(self.shots[1]["status"], "pending")
        framed = {link["target_id"] for link in self.database.tables["asset_links"]}
        self.assertEqual(framed, {ids[0], ids[2], *ids[4:]})

    def test_shots_survive_their_section_being_cut_differently(self) -> None:
        plan = self.plan()
        self.apply(plan)
        ids = [row["id"] for row in self.shots]
        self.database.tables["music_video_songs"][0]["sections"] = [
            {"id": "new", "label": "verse", "start": 0.0, "end": 24.0}, {"id": "c", "label": "chorus", "start": 24.0, "end": 40.0},
        ]
        self.assertTrue(self.apply(plan)["applied"])
        self.assertEqual([row["id"] for row in self.shots], ids)
        self.assertEqual([row["metadata"]["section_id"] for row in self.database.tables["scenes"]], ["c", "new"])

    def test_a_script_is_not_replaced_without_asking(self) -> None:
        self.database.tables["scenes"].append({"id": "old", "project_id": PROJECT, "metadata": {}})
        plan = self.plan()
        self.assertEqual((self.apply(plan)["applied"], self.apply(plan)["scenes_removed"]), (False, 1))
        self.assertEqual(len(self.database.tables["scenes"]), 1)
        self.assertTrue(self.apply(plan, confirmed=True)["applied"])
        self.assertNotIn("old", [row["id"] for row in self.database.tables["scenes"]])

    def test_undescribed_shots_and_running_renders_stop_it(self) -> None:
        plan = self.plan()
        shots = deepcopy(plan["shots"])
        shots[2]["description"] = " "
        edited = self.save(plan, shots=shots).json()
        response = self.client.post(f"{PLAN_URL}/apply", json={"plan_id": edited["plan_id"]})
        self.assertEqual((response.status_code, response.json()["detail"]), (400, "Describe what these shots show first: 3."))
        self.save(plan, shots=plan["shots"])
        self.database.tables["video_generation_batches"] = [{"id": "b", "project_id": PROJECT, "status": "running"}]
        response = self.client.post(f"{PLAN_URL}/apply", json={"plan_id": plan["plan_id"]})
        self.assertEqual(response.status_code, 409)

    def test_frames_are_drawn_from_the_plan_with_each_shots_own_place(self) -> None:
        plan = self.plan()
        shots = deepcopy(plan["shots"])
        shots[1]["place"] = "Street"
        plan = self.save(plan, shots=shots).json()
        self.apply(plan)
        first, second = self.shots[:2]
        self.draw(first)
        scene = {"id": first["scene_id"], "title": "Verse"}
        asha = {"id": "asha", "name": "Asha", "appearance": "yellow dress", "image_url": "https://x/asha.png"}
        rows = [row for row in self.shots if row["scene_id"] == scene["id"]]
        with patch("services.music_video_storyboard._gather_scene_linked_entities", lambda *_: ([asha], None, [])):
            prepared = boards.prepare_song_storyboard(
                PROJECT, scene, deepcopy(rows), redo_all=False, provider="wavespeed", model="m", job_id=None, storyboard_batch_id=None,
            )
        # The finished frame isn't paid for again, and no shot is planned again.
        self.assertEqual([shot["id"] for shot in prepared.pending_shots], [row["id"] for row in rows[1:]])
        drawn = next(row for row in self.shots if row["id"] == second["id"])
        self.assertIn("LOCATION: Street: Night", drawn["prompt"])
        self.assertIn("LOOK OF THE WHOLE VIDEO: Golden light.", drawn["prompt"])
        self.assertIn("Asha sings, take 2.", drawn["metadata"]["styled_prompt"])
        self.assertEqual(drawn["metadata"]["image_references"], ["https://x/asha.png"])
        self.assertEqual(drawn["metadata"]["song_shot"]["id"], shots[1]["id"])

    def test_storyboards_use_the_planned_shots_instead_of_the_screenplay_planner(self) -> None:
        self.apply(self.plan())
        scene = self.database.tables["scenes"][0]
        with (
            patch("services.storyboard_generation._plan_scene_shots", side_effect=AssertionError("planned again")),
            patch("services.music_video_storyboard._gather_scene_linked_entities", lambda *_: ([], None, [])),
        ):
            prepared = storyboards.prepare_scene_storyboard(PROJECT, scene["id"])
        self.assertEqual(prepared.shot_planner, "song")
        self.assertEqual(len(prepared.shots), sum(row["scene_id"] == scene["id"] for row in self.shots))


class ClipTest(unittest.TestCase):
    def test_a_clip_fills_its_time_in_the_song(self) -> None:
        payload = SimpleNamespace(use_shot_durations=True, duration=5)
        seconds = [_shot_clip_seconds({"duration_seconds": planned}, payload) for planned in (2.0, 4.0, 5.3, 8, 15.0)]
        self.assertEqual(seconds, [4, 4, 6, 8, 15])

    def test_the_timeline_knows_a_clip_belongs_to_the_song(self) -> None:
        item = {"id": "i", "asset_id": "a", "start_time": 12.5, "duration": 2, "metadata": {"in_song": True, "source_duration": 4}}
        clip = shot_timeline_clips([item], [{"id": "a", "url": "https://x/a.mp4"}], [], [])[0]
        self.assertEqual((clip.in_song, clip.start_time, clip.duration, clip.source_duration), (True, 12.5, 2, 4))

    def test_longest_shot_matches_the_video_model(self) -> None:
        self.assertEqual(shot_cuts.MAX_SHOT_SECONDS, 15)


if __name__ == "__main__":
    unittest.main()
