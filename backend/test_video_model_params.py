import unittest

from schemas.video_generation import (
    CreateImageToVideoRequest,
    CreateVideoRequest,
    ImageToVideoModel,
    VideoModel,
)
from services.wavespeed_service import (
    _build_image_to_video_params,
    _build_text_to_video_params,
    build_text_to_video_call,
)

IMAGE = "https://example.com/start.png"
LAST = "https://example.com/end.png"


def _t2v(model: VideoModel, **fields) -> dict[str, object]:
    return _build_text_to_video_params(CreateVideoRequest(model=model, prompt="a cat", **fields))


def _i2v(model: ImageToVideoModel, **fields) -> dict[str, object]:
    return _build_image_to_video_params(
        CreateImageToVideoRequest(model=model, prompt="a cat", image_url=IMAGE, **fields)
    )


class TextToVideoParamsTest(unittest.TestCase):
    def test_seedance_2_5_sends_resolution_and_audio(self):
        params = _t2v(VideoModel.seedance_2_5, duration=20, resolution="4k", generate_audio=True, aspect_ratio="21:9")
        self.assertEqual(params, {
            "prompt": "a cat", "aspect_ratio": "21:9", "duration": 20, "resolution": "4k", "generate_audio": True,
        })

    def test_kling_4_0_has_no_audio_switch(self):
        params = _t2v(VideoModel.kling_v4_0, duration=30, resolution="1080p", generate_audio=True)
        self.assertEqual(params, {"prompt": "a cat", "aspect_ratio": "16:9", "duration": 30, "resolution": "1080p"})

    def test_wan_3_0_sends_audio_expansion_and_seed(self):
        params = _t2v(VideoModel.wan_3_0, resolution="480p", generate_audio=False, enable_prompt_expansion=True, seed=7)
        self.assertEqual(params, {
            "prompt": "a cat", "aspect_ratio": "16:9", "duration": 5, "resolution": "480p",
            "generate_audio": False, "enable_prompt_expansion": True, "seed": 7,
        })

    def test_happywan_sends_resolution_and_audio_up_to_45_seconds(self):
        params = _t2v(VideoModel.happywan, duration=45, resolution="1080p", generate_audio=False, aspect_ratio="21:9", seed=9)
        self.assertEqual(params, {
            "prompt": "a cat", "aspect_ratio": "21:9", "duration": 45, "resolution": "1080p", "generate_audio": False,
        })

    def test_magi_2_sends_audio_but_no_resolution(self):
        params = _t2v(VideoModel.magi_2, duration=30, resolution="720p", generate_audio=True, aspect_ratio="3:4")
        self.assertEqual(params, {"prompt": "a cat", "aspect_ratio": "3:4", "duration": 30, "generate_audio": True})

    def test_a_clip_longer_than_the_model_takes_is_refused(self):
        with self.assertRaisesRegex(ValueError, "Kling 4.0 takes clips up to 30 seconds"):
            _call(VideoModel.kling_v4_0, duration=31)
        with self.assertRaisesRegex(ValueError, "MAGI-2 Preview takes clips up to 30 seconds"):
            _call(VideoModel.magi_2, duration=45)


def _call(model: VideoModel, **fields) -> tuple[str, dict[str, object]]:
    return build_text_to_video_call(CreateVideoRequest(model=model, prompt="a cat", **fields))


IMG = ["https://example.com/a.png", "https://example.com/b.png"]
VID = ["https://example.com/a.mp4"]
AUD = ["https://example.com/a.mp3"]


class TextToVideoReferencesTest(unittest.TestCase):
    def test_without_references_the_text_to_video_endpoint_is_called(self):
        endpoint, params = _call(VideoModel.kling_v4_0)
        self.assertEqual(endpoint, "kwaivgi/kling-v4.0/text-to-video")
        self.assertNotIn("images", params)

    def test_seedance_2_5_takes_references_on_text_to_video(self):
        endpoint, params = _call(
            VideoModel.seedance_2_5, reference_images=IMG, reference_videos=VID, reference_audios=AUD, generate_audio=True,
        )
        self.assertEqual(endpoint, "bytedance/seedance-2.5/text-to-video")
        self.assertEqual(params["reference_images"], IMG)
        self.assertEqual(params["reference_videos"], VID)
        self.assertEqual(params["reference_audios"], AUD)
        self.assertIs(params["generate_audio"], True)

    def test_kling_4_0_switches_to_reference_to_video_with_its_field_names(self):
        endpoint, params = _call(
            VideoModel.kling_v4_0, reference_images=IMG, reference_videos=VID, reference_audios=AUD, keep_original_sound=True,
        )
        self.assertEqual(endpoint, "kwaivgi/kling-v4.0/reference-to-video")
        self.assertEqual((params["images"], params["videos"], params["audios"]), (IMG, VID, AUD))
        self.assertIs(params["keep_original_sound"], True)
        self.assertNotIn("reference_images", params)

    def test_kling_4_0_sends_keep_original_sound_only_with_videos(self):
        _, params = _call(VideoModel.kling_v4_0, reference_images=IMG, keep_original_sound=True)
        self.assertNotIn("keep_original_sound", params)

    def test_wan_3_0_switches_to_reference_to_video(self):
        endpoint, params = _call(VideoModel.wan_3_0, reference_audios=AUD, generate_audio=False, seed=4)
        self.assertEqual(endpoint, "alibaba/wan-3.0/reference-to-video")
        self.assertEqual(params["reference_audios"], AUD)
        self.assertEqual((params["generate_audio"], params["seed"]), (False, 4))

    def test_wan_2_7_takes_one_audio_as_a_single_url(self):
        endpoint, params = _call(VideoModel.wan_2_7, reference_audios=AUD)
        self.assertEqual(endpoint, "alibaba/wan-2.7/text-to-video")
        self.assertEqual(params["audio"], AUD[0])

    def test_happywan_switches_to_reference_to_video(self):
        images = [f"https://example.com/{n}.png" for n in range(50)]
        endpoint, params = _call(
            VideoModel.happywan, reference_images=images, reference_videos=VID, reference_audios=AUD,
            duration=45, resolution="1080p", generate_audio=False,
        )
        self.assertEqual(endpoint, "alibaba/happywan/reference-to-video")
        self.assertEqual((params["reference_images"], params["reference_videos"], params["reference_audios"]), (images, VID, AUD))
        self.assertEqual((params["duration"], params["resolution"], params["generate_audio"]), (45, "1080p", False))

    def test_magi_2_switches_to_reference_to_video_with_its_field_names(self):
        endpoint, params = _call(VideoModel.magi_2, reference_images=IMG, reference_videos=VID, reference_audios=AUD)
        self.assertEqual(endpoint, "sand-ai/magi-2/reference-to-video")
        self.assertEqual((params["images"], params["videos"], params["audios"]), (IMG, VID, AUD))
        self.assertNotIn("reference_images", params)
        self.assertNotIn("resolution", params)

    def test_without_references_happywan_and_magi_2_use_text_to_video(self):
        self.assertEqual(_call(VideoModel.happywan)[0], "alibaba/happywan/text-to-video")
        self.assertEqual(_call(VideoModel.magi_2)[0], "sand-ai/magi-2/text-to-video")

    def test_magi_2_takes_up_to_5_reference_videos(self):
        with self.assertRaisesRegex(ValueError, "MAGI-2 Preview takes up to 5 reference videos; 6 were attached"):
            _call(VideoModel.magi_2, reference_videos=VID * 6)

    def test_too_many_references_are_refused(self):
        with self.assertRaisesRegex(ValueError, "Kling 4.0 takes up to 3 reference audio clips; 4 were attached"):
            _call(VideoModel.kling_v4_0, reference_audios=AUD * 4)

    def test_a_kind_the_model_does_not_take_is_refused(self):
        with self.assertRaisesRegex(ValueError, "Wan 2.7 takes no reference images"):
            _call(VideoModel.wan_2_7, reference_images=IMG)
        with self.assertRaisesRegex(ValueError, "takes no reference videos"):
            _call(VideoModel.kling_v3_0_pro, reference_videos=VID)


class ImageToVideoParamsTest(unittest.TestCase):
    def test_seedance_2_5_follows_the_image_aspect_ratio(self):
        params = _i2v(ImageToVideoModel.seedance_2_5, aspect_ratio="9:16", resolution="1080p", last_image=LAST)
        self.assertNotIn("aspect_ratio", params)
        self.assertEqual(params, {
            "prompt": "a cat", "image": IMAGE, "duration": 5, "resolution": "1080p",
            "generate_audio": False, "last_image": LAST,
        })

    def test_kling_4_0_sends_aspect_ratio_without_audio(self):
        params = _i2v(ImageToVideoModel.kling_v4_0, aspect_ratio="21:9", duration=12, generate_audio=True)
        self.assertEqual(params, {
            "prompt": "a cat", "image": IMAGE, "duration": 12, "aspect_ratio": "21:9", "resolution": "720p",
        })

    def test_wan_3_0_sends_audio_expansion_and_seed(self):
        params = _i2v(ImageToVideoModel.wan_3_0, generate_audio=True, enable_prompt_expansion=False, seed=3)
        self.assertEqual(params, {
            "prompt": "a cat", "image": IMAGE, "duration": 5, "resolution": "720p",
            "generate_audio": True, "enable_prompt_expansion": False, "seed": 3,
        })

    def test_happywan_follows_the_image_and_takes_a_last_frame(self):
        params = _i2v(ImageToVideoModel.happywan, aspect_ratio="9:16", duration=45, resolution="480p", last_image=LAST)
        self.assertEqual(params, {
            "prompt": "a cat", "image": IMAGE, "duration": 45, "resolution": "480p",
            "generate_audio": False, "last_image": LAST,
        })

    def test_magi_2_follows_the_image_without_resolution(self):
        params = _i2v(ImageToVideoModel.magi_2, aspect_ratio="9:16", duration=8, generate_audio=True)
        self.assertEqual(params, {"prompt": "a cat", "image": IMAGE, "duration": 8, "generate_audio": True})

    def test_a_clip_longer_than_the_model_takes_is_refused(self):
        with self.assertRaisesRegex(ValueError, "Wan 3.0 takes clips up to 30 seconds"):
            _i2v(ImageToVideoModel.wan_3_0, duration=40)


if __name__ == "__main__":
    unittest.main()
