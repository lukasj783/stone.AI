from enum import Enum
from typing import Literal
from pydantic import BaseModel, Field


class VideoModel(str, Enum):
    kling_v2_6_std = "kwaivgi/kling-v2.6-std/text-to-video"
    kling_v3_0_pro = "kwaivgi/kling-v3.0-pro/text-to-video"
    veo3 = "google/veo3"
    veo3_1_fast = "google/veo3.1-fast/text-to-video"
    veo3_1_lite = "google/veo3.1-lite/text-to-video"
    wan_2_7 = "alibaba/wan-2.7/text-to-video"
    seedance_2_5 = "bytedance/seedance-2.5/text-to-video"
    kling_v4_0 = "kwaivgi/kling-v4.0/text-to-video"
    wan_3_0 = "alibaba/wan-3.0/text-to-video"
    happywan = "alibaba/happywan/text-to-video"
    magi_2 = "sand-ai/magi-2/text-to-video"


class ImageToVideoModel(str, Enum):
    kling_v3_0_std = "kwaivgi/kling-v3.0-std/image-to-video"
    veo3_1 = "google/veo3.1/image-to-video"
    seedance_2_0 = "bytedance/seedance-2.0/image-to-video"
    wan_2_7 = "alibaba/wan-2.7/image-to-video"
    seedance_2_5 = "bytedance/seedance-2.5/image-to-video"
    kling_v4_0 = "kwaivgi/kling-v4.0/image-to-video"
    wan_3_0 = "alibaba/wan-3.0/image-to-video"
    happywan = "alibaba/happywan/image-to-video"
    magi_2 = "sand-ai/magi-2/image-to-video"


# The longest clip any video model takes (HappyWan, 45s). Each model's own limit is
# checked in services.wavespeed_service.
MAX_VIDEO_SECONDS = 45


class MotionTransferModel(str, Enum):
    kling_v3_0_std = "kwaivgi/kling-v3.0-std/motion-control"
    wan_2_2_animate = "wavespeed-ai/wan-2.2/animate"
    steady_dancer = "wavespeed-ai/steady-dancer"


class CreateVideoRequest(BaseModel):
    model: VideoModel
    prompt: str = Field(min_length=1)
    aspect_ratio: str = Field(default="16:9")
    duration: int = Field(default=5, ge=1, le=MAX_VIDEO_SECONDS)
    cfg_scale: float | None = Field(default=0.5)
    resolution: str | None = Field(default="720p")
    generate_audio: bool | None = Field(default=False)
    # Fields that might be needed for other specific models like Kling v3.0 customization
    shot_type: str | None = Field(default=None)
    enable_prompt_expansion: bool | None = Field(default=None)
    seed: int | None = Field(default=None)
    element_list: list | None = Field(default=None)
    multi_prompt: list | None = Field(default=None)
    # Reference media, as public URLs (see /api/video/reference-upload). Each model takes its
    # own number of each kind and names them in the prompt its own way; see
    # services.wavespeed_service.TEXT_TO_VIDEO_REFERENCES. The caps here are the largest any model takes.
    reference_images: list[str] | None = Field(default=None, max_length=50)
    reference_videos: list[str] | None = Field(default=None, max_length=10)
    reference_audios: list[str] | None = Field(default=None, max_length=10)
    # Kling 4.0 with reference videos: keep their own sound instead of generating new audio.
    keep_original_sound: bool | None = Field(default=None)


class CreateImageToVideoRequest(BaseModel):
    model: ImageToVideoModel
    prompt: str = Field(min_length=1)
    image_url: str = Field(min_length=1)
    aspect_ratio: str = Field(default="16:9")
    duration: int = Field(default=5, ge=1, le=MAX_VIDEO_SECONDS)
    cfg_scale: float | None = Field(default=None)
    resolution: str | None = Field(default="720p")
    generate_audio: bool | None = Field(default=False)
    shot_type: str | None = Field(default=None)
    enable_prompt_expansion: bool | None = Field(default=None)
    seed: int | None = Field(default=None)
    last_image: str | None = Field(default=None)
    element_list: list[dict[str, str]] | None = Field(default=None)
    multi_prompt: list[str] | None = Field(default=None)


class CreateVideoResponse(BaseModel):
    model: VideoModel
    video_url: str


class CreateImageToVideoResponse(BaseModel):
    model: ImageToVideoModel
    video_url: str
    image_url: str


SEEDANCE_SHOT_MODEL = "bytedance/seedance-2.0/image-to-video"


class StartShotVideoBatchRequest(BaseModel):
    project_id: str = Field(min_length=1)
    duration: int = Field(default=5, ge=4, le=15)
    # Use each shot's planned clip length (sized from the scene's runtime budget);
    # ``duration`` is then only the fallback for shots without one.
    use_shot_durations: bool = True
    resolution: Literal["480p", "720p", "1080p", "4k"] = "720p"
    aspect_ratio: Literal["16:9", "9:16", "4:3", "3:4", "1:1", "21:9"] = "16:9"
    generate_audio: bool = True


class RetryFailedShotVideosRequest(BaseModel):
    project_id: str = Field(min_length=1)


class ShotVideoItem(BaseModel):
    generation_job_id: str
    shot_id: str
    shot_number: int | None = None
    status: str
    error_message: str | None = None
    video_url: str | None = None


class ShotVideoBatchResponse(BaseModel):
    batch_id: str
    project_id: str
    status: str
    total_jobs: int
    completed_jobs: int
    failed_jobs: int
    settings: dict[str, object]
    jobs: list[ShotVideoItem]


class ShotListItem(BaseModel):
    shot_id: str
    scene_id: str
    scene_slugline: str | None = None
    scene_sort_order: int = 0
    shot_number: int | None = None
    sort_order: int = 0
    description: str | None = None
    camera_angle: str | None = None
    camera_motion: str | None = None
    storyboard_url: str | None = None
    video_asset_id: str | None = None
    video_url: str | None = None
    duration_seconds: float | None = None
    # Clip length planned from the scene's runtime budget.
    planned_seconds: float | None = None
    generation_job_id: str | None = None
    batch_id: str | None = None
    status: str
    error_message: str | None = None


class ShotListResponse(BaseModel):
    project_id: str
    shots: list[ShotListItem]
    # Runtime chosen on the idea form, the sum of planned clip lengths, and the
    # sum of rendered clip lengths (all in seconds).
    target_seconds: int | None = None
    planned_seconds: float | None = None
    rendered_seconds: float | None = None


class AddShotVideoToTimelineRequest(BaseModel):
    project_id: str = Field(min_length=1)
    shot_id: str = Field(min_length=1)
    asset_id: str = Field(min_length=1)


class AddShotVideoToTimelineResponse(BaseModel):
    timeline_item_id: str
    track_id: str
    start_time: float
    created: bool


class ShotTimelineClip(BaseModel):
    """A shot video placed on the project timeline from the Shot List."""
    timeline_item_id: str
    shot_id: str | None
    asset_id: str
    url: str
    start_time: float
    duration: float
    # "Scene 2 · Shot 3", for the timeline and asset names.
    label: str
    # A shot cut to a song: it belongs at ``start_time``, and ``duration`` may be shorter than its file.
    in_song: bool = False
    source_duration: float | None = None


class ShotTimelineResponse(BaseModel):
    project_id: str
    clips: list[ShotTimelineClip]


class CreateMotionTransferRequest(BaseModel):
    model: MotionTransferModel
    image_url: str = Field(min_length=1)
    video_url: str = Field(min_length=1)
    prompt: str = Field(default="")
    resolution: str | None = Field(default="480p")
    seed: int | None = Field(default=-1)
    character_orientation: str | None = Field(default="video")
    keep_original_sound: bool | None = Field(default=True)
    shot_type: str | None = Field(default="customize")
    element_list: list | None = Field(default=None)


class CreateMotionTransferResponse(BaseModel):
    model: MotionTransferModel
    video_url: str
    image_url: str
    source_video_url: str


class AssetDeleteRequest(BaseModel):
    id: int
    url: str

class BatchDeleteRequest(BaseModel):
    items: list[AssetDeleteRequest]


class ResultDeleteRequest(BaseModel):
    """A result to delete, by the URL the page shows for it."""
    url: str


class LipsyncModel(str, Enum):
    infinitetalk_fast = "wavespeed-ai/infinitetalk-fast"
    infinitetalk_fast_multi = "wavespeed-ai/infinitetalk-fast/multi"
    infinitetalk_video_to_video = "wavespeed-ai/infinitetalk-fast/video-to-video"
    infinitetalk_video_to_video_multi = "wavespeed-ai/infinitetalk/video-to-video-multi"
    longcat_avatar = "wavespeed-ai/longcat-avatar"


class CreateLipsyncRequest(BaseModel):
    model: LipsyncModel
    # Image base models need image_url, video base models need video_url
    image_url: str | None = Field(default=None)
    video_url: str | None = Field(default=None)
    # Single audio models use audio_url, multi use left/right
    audio_url: str | None = Field(default=None)
    left_audio_url: str | None = Field(default=None)
    right_audio_url: str | None = Field(default=None)
    # Extra parameters
    order: str | None = Field(default="meanwhile")
    resolution: str | None = Field(default="480p")
    seed: int | None = Field(default=-1)


class CreateLipsyncResponse(BaseModel):
    model: LipsyncModel
    video_url: str
    # Echo back inputs depending on what was provided
    image_url: str | None
    source_video_url: str | None
    audio_url: str | None
