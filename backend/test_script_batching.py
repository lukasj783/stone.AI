import json
import unittest
from pathlib import Path

from services.script_config import build_engine_config
from services.script_generation import (
    build_batch_block_prompt,
    build_block_prompt,
    group_units_for_writing,
    write_unit_blocks,
)


FIXTURE = Path(__file__).parent / "test_fixtures" / "script_engine_config.json"
CONFIG = build_engine_config(json.loads(FIXTURE.read_text(encoding="utf-8")))
FILM = CONFIG.project_type("feature_film")
AD = CONFIG.project_type("advertisement")


def _scene(title: str, seconds: float | None = 60) -> dict:
    return {"id": title, "title": title, "summary": f"What happens in {title}.", "duration_seconds": seconds}


def _words(count: int) -> str:
    return " ".join(["word"] * count)


def _blocks(text: str) -> list[dict]:
    return [{"block_type": "action", "content": text}]


class ScriptedModel:
    """Answers batch prompts with ``batch_reply`` and single-scene prompts per scene title."""

    def __init__(self, batch_reply=None, single_words: int = 200) -> None:
        self.batch_reply = batch_reply
        self.single_words = single_words
        self.prompts: list[str] = []

    def __call__(self, prompt: str) -> str:
        self.prompts.append(prompt)
        if '"units"' in prompt:
            reply = self.batch_reply(prompt) if callable(self.batch_reply) else self.batch_reply
            return reply if isinstance(reply, str) else json.dumps(reply)
        return json.dumps({"blocks": _blocks("single " + _words(self.single_words))})

    @property
    def batch_calls(self) -> int:
        return sum('"units"' in p for p in self.prompts)

    @property
    def single_calls(self) -> int:
        return len(self.prompts) - self.batch_calls


def _batch_of(*word_counts: int) -> dict:
    return {"units": [{"index": i + 1, "blocks": _blocks(_words(n))} for i, n in enumerate(word_counts)]}


def _run(model, units, type_config=FILM, max_units: int = 4):
    return list(write_unit_blocks(
        model, type_config, type_config.default_format, units, "- MARA", "This is the first scene.",
        max_units=max_units,
    ))


class GroupingTests(unittest.TestCase):
    """Neighbouring units are written together, but never so many that they get shortened."""

    def test_consecutive_units_are_grouped_up_to_four(self) -> None:
        units = [_scene(f"S{i}", 45) for i in range(6)]
        self.assertEqual([[u["title"] for u in g] for g in group_units_for_writing(units)],
                         [["S0", "S1", "S2", "S3"], ["S4", "S5"]])

    def test_a_group_stops_at_four_minutes_of_screen_time(self) -> None:
        units = [_scene("A", 120), _scene("B", 100), _scene("C", 60), _scene("D", 30)]
        self.assertEqual([[u["title"] for u in g] for g in group_units_for_writing(units)], [["A", "B"], ["C", "D"]])

    def test_a_long_unit_is_written_alone(self) -> None:
        units = [_scene("A", 30), _scene("Long", 400), _scene("B", 30)]
        self.assertEqual([[u["title"] for u in g] for g in group_units_for_writing(units)], [["A"], ["Long"], ["B"]])

    def test_unit_without_a_duration_counts_as_a_minute(self) -> None:
        units = [_scene(f"S{i}", None) for i in range(5)]
        self.assertEqual([len(g) for g in group_units_for_writing(units)], [4, 1])

    def test_max_units_one_writes_each_unit_alone(self) -> None:
        units = [_scene(f"S{i}", 10) for i in range(3)]
        self.assertEqual([len(g) for g in group_units_for_writing(units, max_units=1)], [1, 1, 1])


class BatchPromptTests(unittest.TestCase):
    def test_one_unit_uses_the_single_unit_prompt(self) -> None:
        unit = _scene("Kitchen", 60)
        self.assertEqual(
            build_batch_block_prompt(FILM, FILM.default_format, [unit], "- MARA", "start"),
            build_block_prompt(FILM, FILM.default_format, unit, "- MARA", "start"),
        )

    def test_each_unit_keeps_its_own_brief_and_length(self) -> None:
        units = [_scene("Kitchen", 60), _scene("Street", 90)]
        prompt = build_batch_block_prompt(FILM, FILM.default_format, units, "- MARA", "Door slams.")
        self.assertIn("1. Scene: Kitchen", prompt)
        self.assertIn("2. Scene: Street", prompt)
        self.assertIn("What happens in Street.", prompt)
        self.assertIn("about 60 seconds", prompt)
        self.assertIn("about 90 seconds", prompt)
        self.assertIn("Door slams.", prompt)
        self.assertIn("Write every scene in full at its own target length", prompt)
        self.assertIn('"index": 1', prompt)
        self.assertIn("- action:", prompt)
        self.assertNotIn('"character_name": null', prompt)


class WriteUnitBlocksTests(unittest.TestCase):
    def test_short_ad_is_written_in_one_call(self) -> None:
        units = [_scene(f"Beat {i}", 5) for i in range(4)]
        model = ScriptedModel(_batch_of(20, 20, 20, 20))
        results = _run(model, units, AD)
        self.assertEqual(len(model.prompts), 1)
        self.assertEqual([u["title"] for u, _ in results], ["Beat 0", "Beat 1", "Beat 2", "Beat 3"])
        self.assertTrue(all(rows for _, rows in results))

    def test_blocks_go_to_the_unit_with_their_index(self) -> None:
        reply = {"units": [
            {"index": 2, "blocks": _blocks("second " + _words(150))},
            {"index": 1, "blocks": _blocks("first " + _words(150))},
        ]}
        results = _run(ScriptedModel(reply), [_scene("A"), _scene("B")])
        self.assertTrue(results[0][1][0].content.startswith("first"))
        self.assertTrue(results[1][1][0].content.startswith("second"))

    def test_unit_missing_from_the_reply_is_written_alone(self) -> None:
        reply = {"units": [{"index": 1, "blocks": _blocks(_words(150))}]}
        model = ScriptedModel(reply)
        results = _run(model, [_scene("A"), _scene("B")])
        self.assertEqual((model.batch_calls, model.single_calls), (1, 1))
        self.assertTrue(results[1][1][0].content.startswith("single"))
        self.assertIn("Scene: B", model.prompts[1])

    def test_underwritten_unit_is_rewritten_alone(self) -> None:
        # 60 s of screen time written as a 12-word stub: a batch that ran out of steam.
        model = ScriptedModel(_batch_of(150, 12))
        results = _run(model, [_scene("A"), _scene("B")])
        self.assertEqual(model.single_calls, 1)
        self.assertTrue(results[1][1][0].content.startswith("single"))
        self.assertFalse(results[0][1][0].content.startswith("single"))

    def test_visual_only_short_beat_is_not_rewritten(self) -> None:
        model = ScriptedModel(_batch_of(12, 12))
        _run(model, [_scene("A", 5), _scene("B", 5)], AD)
        self.assertEqual(model.single_calls, 0)

    def test_broken_batch_reply_falls_back_to_one_call_per_unit(self) -> None:
        model = ScriptedModel("not json")
        results = _run(model, [_scene("A"), _scene("B")])
        self.assertEqual((model.batch_calls, model.single_calls), (1, 2))
        self.assertTrue(all(rows for _, rows in results))

    def test_failing_model_marks_units_empty_instead_of_raising(self) -> None:
        def broken(prompt: str) -> str:
            raise RuntimeError("provider down")
        results = _run(broken, [_scene("A"), _scene("B")])
        self.assertEqual([rows for _, rows in results], [[], []])

    def test_next_batch_continues_from_the_last_unit_written(self) -> None:
        units = [_scene(f"S{i}", 45) for i in range(5)]
        model = ScriptedModel(lambda prompt: _batch_of(*([150] * prompt.count(". Scene: "))))
        model.single_words = 150
        _run(model, units)
        self.assertIn("This is the first scene.", model.prompts[0])
        self.assertIn("[ACTION] " + _words(150), model.prompts[1])

    def test_max_units_one_keeps_the_old_one_call_per_unit(self) -> None:
        model = ScriptedModel()
        _run(model, [_scene("A"), _scene("B")], max_units=1)
        self.assertEqual((model.batch_calls, model.single_calls), (0, 2))


if __name__ == "__main__":
    unittest.main()
