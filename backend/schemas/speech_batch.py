from pydantic import BaseModel, Field


class SpeechBatchPreflight(BaseModel):
    """What 'Generate speech for all scenes at once' would do, shown before it starts."""

    project_id: str
    total_lines: int
    lines_to_voice: int
    # Lines whose clip already matches their text and voice: not spoken again.
    lines_skipped: int
    scenes_to_voice: int
    estimated_characters: int
    missing_voices: list[str] = Field(default_factory=list)
    # None when the API key can't read the ElevenLabs subscription.
    quota_remaining: int | None = None
    # Characters the batch needs beyond what is left this period (0 = enough).
    quota_shortfall: int = 0
    # Lines spoken at the same time (ELEVENLABS_MAX_CONCURRENCY).
    concurrency: int


class SpeechBatchProjectRequest(BaseModel):
    project_id: str = Field(min_length=1)


class SpeechBatchScene(BaseModel):
    scene_id: str
    total_lines: int
    completed_lines: int
    failed_lines: int


class SpeechBatchFailure(BaseModel):
    scene_id: str
    block_id: str
    message: str


class SpeechBatchResponse(BaseModel):
    batch_id: str
    project_id: str
    # queued | running | complete | failed | cancelled
    status: str
    model: str | None = None
    error_message: str | None = None
    total_lines: int
    completed_lines: int
    failed_lines: int
    cancelled_lines: int
    characters_used: int
    estimated_characters: int
    # "celery" (Redis workers) or "local" (worker threads inside the backend, the fallback).
    runner: str = "celery"
    created_at: str | None = None
    completed_at: str | None = None
    scenes: list[SpeechBatchScene] = Field(default_factory=list)
    failures: list[SpeechBatchFailure] = Field(default_factory=list)
