import json
import unittest
from unittest.mock import MagicMock, patch

from routers import story
from services.script_text import script_as_text


SCREENPLAY = {"scenes": [
    {"slugline_raw": "INT. KITCHEN - NIGHT", "blocks": [
        {"block_type": "scene_heading", "content": "INT. KITCHEN - NIGHT", "character_name": None, "parenthetical": None, "metadata": {}},
        {"block_type": "action", "content": "Rain on the window. MARA (30s, scar on her chin) grips a brass key.",
         "character_name": None, "parenthetical": None, "metadata": {}},
        {"block_type": "dialogue", "content": "Who's there?", "character_name": "MARA", "parenthetical": "(whispering)", "metadata": {}},
    ]},
    {"slugline_raw": "EXT. STREET - DAY", "blocks": [
        {"block_type": "voice_over", "content": "She never went back.", "character_name": "NARRATOR",
         "parenthetical": None, "metadata": {"mood": "wistful"}},
    ]},
]}


class ScriptAsTextTests(unittest.TestCase):
    """The extractors read the script as compact lines, not JSON full of nulls."""

    def test_blocks_become_one_line_each_under_numbered_scenes(self) -> None:
        self.assertEqual(script_as_text(SCREENPLAY), "\n".join([
            "SCENE 0: INT. KITCHEN - NIGHT",
            "[SCENE_HEADING] INT. KITCHEN - NIGHT",
            "[ACTION] Rain on the window. MARA (30s, scar on her chin) grips a brass key.",
            "[DIALOGUE] MARA (whispering): Who's there?",
            "",
            "SCENE 1: EXT. STREET - DAY",
            "[VOICE_OVER] NARRATOR {mood: wistful}: She never went back.",
        ]))

    def test_supplied_scene_index_is_kept(self) -> None:
        text = script_as_text({"scenes": [{"scene_index": 4, "slugline_raw": "A", "blocks": []}]})
        self.assertEqual(text, "SCENE 4: A")

    def test_text_is_much_smaller_than_the_json(self) -> None:
        self.assertLess(len(script_as_text(SCREENPLAY)), len(json.dumps(SCREENPLAY)) * 0.6)


class ExtractorPromptTests(unittest.TestCase):
    def _prompt(self, extractor, reply: str) -> str:
        captured: dict = {}

        def fake_run(client, prompt, **kwargs):
            captured["prompt"] = prompt
            return reply

        with patch.object(story, "_run_gemini", side_effect=fake_run):
            extractor(MagicMock(), SCREENPLAY)
        return captured["prompt"]

    def test_character_extractor_reads_the_compact_script(self) -> None:
        prompt = self._prompt(story._extract_script_characters, '{"characters": []}')
        self.assertIn("[DIALOGUE] MARA (whispering): Who's there?", prompt)
        self.assertNotIn('"content":', prompt)
        self.assertNotIn("Script JSON", prompt)

    def test_object_extractor_reads_the_compact_script_with_scene_indexes(self) -> None:
        prompt = self._prompt(story._extract_script_objects, '{"objects": []}')
        self.assertIn("SCENE 1: EXT. STREET - DAY", prompt)
        self.assertIn("grips a brass key", prompt)
        self.assertNotIn('"content":', prompt)
        self.assertIn("number after SCENE", prompt)


if __name__ == "__main__":
    unittest.main()
