from typing import Literal

from pydantic import BaseModel, Field

SongStep = Literal["vocals", "structure", "lyrics", "director"]
ShotType = Literal["performance", "dance", "story", "detail"]
ReferenceKind = Literal["character", "location", "object", "style", "motion"]
Pacing = Literal["calm", "balanced", "fast"]


class SongStepState(BaseModel):
    status: Literal["waiting", "running", "done", "failed"]
    # Why the step failed, in words for the user.
    message: str | None = None


class SongSection(BaseModel):
    id: str
    label: str
    start: float
    end: float
    # Average loudness, 0 to 1.
    energy: float


class LyricLine(BaseModel):
    text: str
    section: str | None = None
    start: float | None = None
    end: float | None = None
    # False when the time is a guess (or missing) because the line wasn't heard.
    timed: bool = False


class SectionDirection(BaseModel):
    section_id: str
    mood: str = Field(max_length=2000)
    meaning: str = Field(max_length=2000)
    # What we see while this section plays.
    idea: str = Field(max_length=2000)
    shot_type: ShotType


class Direction(BaseModel):
    """The music director's proposal for the video."""

    summary: str = Field(max_length=2000)
    genre: str = Field(max_length=2000)
    mood: str = Field(max_length=2000)
    themes: list[str] = Field(max_length=8)
    story: str = Field(max_length=2000)
    look: str = Field(max_length=2000)
    sections: list[SectionDirection] = Field(max_length=80)


class DirectionResponse(Direction):
    # The sections or lyrics changed after the director heard the song.
    is_outdated: bool


class SongResponse(BaseModel):
    project_id: str
    run_id: str
    status: Literal["running", "ready", "failed"]
    steps: dict[SongStep, SongStepState]
    error_message: str | None = None
    file_name: str
    audio_url: str
    vocals_url: str | None = None
    duration: float
    language: str | None = None
    bpm: float | None = None
    beat_offset: float
    beats: list[float]
    downbeats: list[float]
    peaks: list[float]
    energy: list[float]
    sections: list[SongSection]
    user_lyrics: str
    lyric_lines: list[LyricLine]
    # Whether pasted lyrics can be timed without paying to listen again.
    has_heard_words: bool
    direction: DirectionResponse | None = None
    # What the user asked the director for.
    director_note: str
    confirmed_at: str | None = None


class MusicVideoReference(BaseModel):
    id: str
    kind: ReferenceKind
    name: str
    url: str


class MusicVideoInputsResponse(BaseModel):
    song: SongResponse | None = None
    references: list[MusicVideoReference]


class AnalyseSongRequest(BaseModel):
    # Leave out to run the steps that didn't finish, or every step when all of them did.
    steps: list[SongStep] | None = None
    language: str | None = Field(default=None, max_length=10)
    director_note: str | None = Field(default=None, max_length=2000)


class SectionEdit(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    label: str
    start: float = Field(ge=0)


class LyricLineEdit(BaseModel):
    text: str = Field(max_length=500)
    section: str | None = Field(default=None, max_length=40)
    start: float | None = None
    end: float | None = None
    timed: bool = False


class SaveSongRequest(BaseModel):
    # The song the edits were made on; saving to a song that was replaced since is refused.
    run_id: str
    sections: list[SectionEdit] | None = Field(default=None, max_length=80)
    lyric_lines: list[LyricLineEdit] | None = Field(default=None, max_length=600)
    user_lyrics: str | None = None
    bpm: float | None = Field(default=None, ge=40, le=240)
    beat_offset: float | None = Field(default=None, ge=0, le=60)
    direction: Direction | None = None
    confirmed: bool | None = None


class PlannedEntity(BaseModel):
    """A place or an object of the video."""

    name: str = Field(max_length=80)
    description: str = Field(default="", max_length=2000)


class PlannedCharacter(PlannedEntity):
    role: Literal["main", "supporting", "extra"] = "supporting"


class PlannedShot(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    # A shot ends where the next one starts, so a sent ``end`` is worked out again.
    start: float = Field(ge=0)
    end: float = 0
    type: ShotType
    description: str = Field(max_length=2000)
    shot_size: str
    camera_angle: str
    camera_motion: str
    characters: list[str] = Field(max_length=20)
    place: str
    objects: list[str] = Field(max_length=20)


class PlanContent(BaseModel):
    # The video from beginning to end, and what every shot's picture has in common.
    concept: str = Field(max_length=2000)
    look: str = Field(max_length=2000)
    characters: list[PlannedCharacter]
    places: list[PlannedEntity]
    objects: list[PlannedEntity]
    shots: list[PlannedShot]


class PlanResponse(PlanContent):
    project_id: str
    # Changes every time the shots are planned; edits name it.
    plan_id: str
    status: Literal["running", "ready", "failed"]
    error_message: str | None = None
    pacing: Pacing
    note: str
    # The sections or lyrics changed after the shots were planned.
    is_outdated: bool
    # When the plan last became scenes and shots, and whether it changed since.
    applied_at: str | None = None
    is_changed: bool


class CurrentPlanResponse(BaseModel):
    plan: PlanResponse | None = None


class PlanShotsRequest(BaseModel):
    pacing: Pacing = "balanced"
    note: str = Field(default="", max_length=2000)


class SavePlanRequest(BaseModel):
    plan_id: str
    concept: str | None = Field(default=None, max_length=2000)
    look: str | None = Field(default=None, max_length=2000)
    characters: list[PlannedCharacter] | None = Field(default=None, max_length=20)
    places: list[PlannedEntity] | None = Field(default=None, max_length=20)
    objects: list[PlannedEntity] | None = Field(default=None, max_length=20)
    shots: list[PlannedShot] | None = Field(default=None, max_length=400)


class ApplyPlanRequest(BaseModel):
    plan_id: str
    # Agrees to removing the scenes and frames counted in the answer.
    confirmed: bool = False


class ApplyPlanResponse(BaseModel):
    # False when nothing was changed because ``confirmed`` is needed.
    applied: bool
    plan: PlanResponse
    scenes: int
    shots: int
    scenes_removed: int
    frames_removed: int
    # People, places and objects whose reference picture couldn't be copied.
    pictures_missing: list[str]


RenderMethod = Literal["lip_sync", "dance", "animate"]
VideoResolution = Literal["480p", "720p", "1080p"]


class ShotVideo(BaseModel):
    shot_id: str
    scene_id: str
    # Counted through the whole song.
    number: int
    section: str
    start: float
    end: float
    type: str
    description: str
    shot_size: str
    characters: list[str]
    # Length of the clip to render: whole seconds, trimmed to the shot on the timeline.
    seconds: int
    method: RenderMethod
    # What the user picked instead of the automatic choice.
    chosen_method: RenderMethod | None = None
    dance_id: str | None = None
    frame_url: str | None = None
    video_url: str | None = None
    status: Literal["no_frame", "ready", "queued", "rendering", "complete", "outdated", "failed"]
    # Why it failed, or why its video no longer fits.
    message: str | None = None


class DanceVideo(BaseModel):
    id: str
    name: str
    url: str


class ShotVideosResponse(BaseModel):
    shots: list[ShotVideo]
    # US dollars per second, by method and resolution.
    prices: dict[RenderMethod, dict[VideoResolution, float]]
    song_url: str
    # False: the voice couldn't be separated, so lip sync listens to the whole song.
    has_vocals: bool
    dances: list[DanceVideo]


class ChooseMethodRequest(BaseModel):
    # None: whatever fits the shot's type.
    method: RenderMethod | None = None
    dance_id: str | None = None


class RenderShotsRequest(BaseModel):
    resolution: VideoResolution = "720p"
    # None: every shot that has a frame but no video that fits.
    shot_ids: list[str] | None = Field(default=None, max_length=400)


class RenameReferenceRequest(BaseModel):
    name: str = Field(max_length=200)
