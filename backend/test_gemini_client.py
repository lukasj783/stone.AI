import unittest

from services.gemini_client import usage_line


class UsageLineTests(unittest.TestCase):
    """Each text call logs what it cost, tagged with the step that made it."""

    def test_token_counts_are_reported_with_the_label(self) -> None:
        prediction = {"metrics": {"input_token_count": 1200, "output_token_count": 3400, "predict_time": 7.25}}
        self.assertEqual(usage_line("scene", prediction), "Gemini usage [scene]: input=1200 output=3400 tokens, 7.2s")

    def test_missing_metrics_still_name_the_step(self) -> None:
        self.assertEqual(usage_line("plan", {}), "Gemini usage [plan]: no token metrics returned")

    def test_partial_metrics_report_what_is_there(self) -> None:
        prediction = {"metrics": {"output_token_count": 90}}
        self.assertEqual(usage_line("outline", prediction), "Gemini usage [outline]: input=? output=90 tokens")


if __name__ == "__main__":
    unittest.main()
