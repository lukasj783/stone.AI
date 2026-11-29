import asyncio
import json
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from routers import story
from services.script_config import build_engine_config


FIXTURE = Path(__file__).parent / "test_fixtures" / "script_engine_config.json"
FILM = build_engine_config(json.loads(FIXTURE.read_text(encoding="utf-8"))).project_type("feature_film")


class FakeQuery:
    def __init__(self, db: "FakeSupabase", table: str) -> None:
        self.db, self.table_name, self.filters = db, table, []
        self.action, self.values, self.order_key = "select", None, None

    def select(self, *_columns):
        return self

    def insert(self, row):
        self.action, self.values = "insert", row
        return self

    def update(self, values):
        self.action, self.values = "update", values
        return self

    def delete(self):
        self.action = "delete"
        return self

    def eq(self, key, value):
        self.filters.append((key, value))
        return self

    def order(self, key, desc=False):
        self.order_key = key
        return self

    def execute(self):
        rows = self.db.tables.setdefault(self.table_name, [])
        if self.action == "insert":
            rows.append(dict(self.values))
            return SimpleNamespace(data=[self.values])
        matched = [row for row in rows if all(row.get(k) == v for k, v in self.filters)]
        if self.action == "update":
            for row in matched:
                row.update(self.values)
        elif self.action == "delete":
            self.db.tables[self.table_name] = [row for row in rows if row not in matched]
        if self.order_key:
            matched = sorted(matched, key=lambda row: row.get(self.order_key) or 0)
        return SimpleNamespace(data=matched)


class FakeSupabase:
    def __init__(self, **tables) -> None:
        self.tables = {name: [dict(row) for row in rows] for name, rows in tables.items()}

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self, name)


def _block(scene_id: str, content: str, sort: int = 0, **extra) -> dict:
    return {"project_id": "p1", "scene_id": scene_id, "block_type": "action", "content": content,
            "character_name": None, "parenthetical": None, "metadata": {}, "sort_order": sort, **extra}


class RewriteExtractionTests(unittest.TestCase):
    """Character extraction must read the whole script, not just the units a run wrote."""

    def test_rewriting_one_scene_still_extracts_from_the_whole_script(self) -> None:
        db = FakeSupabase(
            scenes=[
                {"id": "s0", "project_id": "p1", "slugline_raw": "INT. KITCHEN - NIGHT", "sort_order": 0, "is_leaf": True},
                {"id": "s1", "project_id": "p1", "slugline_raw": "EXT. STREET - DAY", "sort_order": 1, "is_leaf": True},
                {"id": "s2", "project_id": "p1", "slugline_raw": "INT. CAR - NIGHT", "sort_order": 2, "is_leaf": True},
            ],
            script_blocks=[
                _block("s0", "MARA, tall with cropped grey hair, grips a brass key."),
                _block("s2", "Mara drives in silence."),
            ],
        )
        captured: dict = {}

        def fake_extract(client, screenplay, allowed_types):
            captured["screenplay"] = screenplay
            return []

        reply = json.dumps({"blocks": [{"block_type": "action", "content": "Rain hammers the street."}]})
        context = SimpleNamespace(type_config=FILM, format=FILM.default_format)
        with patch.object(story, "require_supabase_client", return_value=db), \
                patch.object(story, "load_project_script_context", return_value=context), \
                patch.object(story, "_run_gemini", return_value=reply), \
                patch.object(story, "_extract_script_characters", side_effect=fake_extract), \
                patch.object(story, "_persist_script_characters"), \
                patch.object(story, "compile_project_script"), \
                patch.object(story, "save_compiled_script"), \
                patch.object(story.asyncio, "sleep", return_value=None):
            asyncio.run(story.progressive_generation_worker(
                "p1", [{"id": "s1", "slugline_raw": "EXT. STREET - DAY"}], "- MARA", {"genres": []}, max_batch_units=1,
            ))

        scenes = captured["screenplay"]["scenes"]
        self.assertEqual([scene["slugline_raw"] for scene in scenes],
                         ["INT. KITCHEN - NIGHT", "EXT. STREET - DAY", "INT. CAR - NIGHT"])
        self.assertEqual([[block["content"] for block in scene["blocks"]] for scene in scenes], [
            ["MARA, tall with cropped grey hair, grips a brass key."],
            ["Rain hammers the street."],
            ["Mara drives in silence."],
        ])


if __name__ == "__main__":
    unittest.main()
