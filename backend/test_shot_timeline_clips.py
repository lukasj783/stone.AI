import unittest

from routers.video_generation import shot_timeline_clips


class ShotTimelineClipsTest(unittest.TestCase):
    def test_clips_are_labelled_and_in_timeline_order(self) -> None:
        items = [
            {"id": "i2", "asset_id": "a2", "start_time": 5, "duration": 4, "metadata": {"shot_id": "s2"}},
            {"id": "i1", "asset_id": "a1", "start_time": 0, "duration": 5, "metadata": {"shot_id": "s1"}},
        ]
        assets = [{"id": "a1", "url": "https://x/a1.mp4"}, {"id": "a2", "url": "https://x/a2.mp4"}]
        shots = [{"id": "s1", "scene_id": "c1", "shot_number": 1}, {"id": "s2", "scene_id": "c2", "shot_number": 3}]
        # Scene numbers follow sort_order, not list order.
        scenes = [{"id": "c2", "sort_order": 1}, {"id": "c1", "sort_order": 0}]

        clips = shot_timeline_clips(items, assets, shots, scenes)

        self.assertEqual([clip.timeline_item_id for clip in clips], ["i1", "i2"])
        self.assertEqual([clip.label for clip in clips], ["Scene 1 · Shot 1", "Scene 2 · Shot 3"])
        self.assertEqual((clips[1].url, clips[1].start_time, clips[1].duration), ("https://x/a2.mp4", 5.0, 4.0))

    def test_items_without_a_playable_url_are_left_out(self) -> None:
        items = [{"id": "i1", "asset_id": "gone", "start_time": 0, "duration": 5, "metadata": {}}]
        self.assertEqual(shot_timeline_clips(items, [], [], []), [])

    def test_a_clip_without_shot_details_gets_a_plain_label(self) -> None:
        items = [{"id": "i1", "asset_id": "a1", "start_time": 0, "duration": None, "metadata": None}]
        clips = shot_timeline_clips(items, [{"id": "a1", "url": "https://x/a1.mp4"}], [], [])
        self.assertEqual((clips[0].label, clips[0].shot_id, clips[0].duration), ("Shot video", None, 5.0))


if __name__ == "__main__":
    unittest.main()
