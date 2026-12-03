"""Endpoints for generating every scene's speech at once (see services/speech_batch.py).

Lines go to the Celery speech worker when Redis and the worker are running, and otherwise
run on worker threads inside this backend (services/speech_local_runner.py).
"""

import asyncio
from collections.abc import Sequence
from typing import Any

from fastapi import APIRouter, HTTPException

from schemas.speech_batch import SpeechBatchPreflight, SpeechBatchProjectRequest, SpeechBatchResponse
from services import speech_batch as batches
from services.speech_local_runner import local_runner

router = APIRouter(prefix="/api/story/audio/batches", tags=["audio"])

INTERRUPTED_MESSAGE = (
    "Stopped because the backend restarted before every line was spoken. "
    "Retry to continue; lines already spoken are kept and not paid for again."
)
MIGRATION_MISSING_MESSAGE = (
    "The database isn't set up for generating all speech yet. Run "
    "supabase/migrations/20261201090000_speech_batches.sql in the Supabase SQL editor, then try again."
)


def _migration_missing(error: Exception) -> bool:
    text = str(error)
    return ("speech_batches" in text or "speech_batch_id" in text) and (
        "does not exist" in text or "Could not find" in text or "PGRST205" in text or "42P01" in text or "42703" in text
    )


def _http_error(error: Exception, action: str) -> HTTPException:
    if _migration_missing(error):
        return HTTPException(status_code=503, detail=MIGRATION_MISSING_MESSAGE)
    if isinstance(error, batches.SpeechQueueUnavailable):
        return HTTPException(status_code=503, detail=str(error))
    if isinstance(error, batches.SpeechBatchError):
        status = 409 if "already being generated" in str(error) or "still running" in str(error) else 400
        return HTTPException(status_code=status, detail=str(error))
    if isinstance(error, ValueError):
        return HTTPException(status_code=400, detail=str(error))
    return HTTPException(status_code=500, detail=f"{action} failed: {error}")


def _dispatch(runner: str, batch_id: str, job_ids: Sequence[str]) -> None:
    if runner == batches.RUNNER_LOCAL:
        local_runner.start(batch_id, job_ids)
        return
    from tasks.speech_tasks import voice_speech_line

    try:
        for job_id in job_ids:
            voice_speech_line.delay(job_id)
    except Exception as error:
        batches.fail_batch(batch_id, "Could not queue the lines. Check that Redis is running, then try again.")
        raise batches.SpeechQueueUnavailable(str(error)) from error


def _status(batch_id: str, project_id: str) -> dict[str, Any]:
    """Batch progress; a fallback batch with no work left in this backend is marked stopped
    (the backend restarted), so the page doesn't wait forever."""
    status = batches.batch_status(batch_id, project_id)
    if (
        status["runner"] == batches.RUNNER_LOCAL
        and status["status"] in batches.ACTIVE_STATUSES
        and not local_runner.is_live(batch_id)
    ):
        batches.cancel_batch(batch_id, INTERRUPTED_MESSAGE)
        status = batches.batch_status(batch_id, project_id)
    return status


@router.get("/preflight", response_model=SpeechBatchPreflight)
async def preflight(project_id: str) -> SpeechBatchPreflight:
    """Lines that would be spoken, lines skipped as up to date, characters needed and the quota left."""
    try:
        plan = await asyncio.to_thread(batches.batch_preflight, project_id)
        return SpeechBatchPreflight(**{key: value for key, value in plan.items() if key != "lines"})
    except Exception as error:
        raise _http_error(error, "Checking the lines") from error


def _start(project_id: str) -> SpeechBatchResponse:
    existing = batches.active_batch_id(project_id)
    if existing:
        _status(existing, project_id)  # clears a batch left behind by a restart
    runner = batches.runner_for_new_work()
    batch_id, job_ids = batches.create_batch(project_id, runner)
    _dispatch(runner, batch_id, job_ids)
    return SpeechBatchResponse(**_status(batch_id, project_id))


@router.post("", response_model=SpeechBatchResponse, status_code=202)
async def start_batch(payload: SpeechBatchProjectRequest) -> SpeechBatchResponse:
    """Speak every line that has no up-to-date clip yet, across all scenes."""
    try:
        return await asyncio.to_thread(_start, payload.project_id)
    except Exception as error:
        raise _http_error(error, "Starting the batch") from error


def _active(project_id: str) -> SpeechBatchResponse | None:
    batch_id = batches.active_batch_id(project_id)
    return SpeechBatchResponse(**_status(batch_id, project_id)) if batch_id else None


@router.get("/active", response_model=SpeechBatchResponse | None)
async def active_batch(project_id: str) -> SpeechBatchResponse | None:
    """The project's running batch, so a reloaded page picks its progress back up."""
    try:
        return await asyncio.to_thread(_active, project_id)
    except Exception as error:
        raise _http_error(error, "Loading the batch") from error


@router.get("/{batch_id}", response_model=SpeechBatchResponse)
async def get_batch(batch_id: str, project_id: str) -> SpeechBatchResponse:
    try:
        return SpeechBatchResponse(**await asyncio.to_thread(_status, batch_id, project_id))
    except batches.SpeechBatchError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except Exception as error:
        raise _http_error(error, "Loading the batch") from error


def _retry(batch_id: str, project_id: str) -> SpeechBatchResponse:
    _status(batch_id, project_id)
    runner = batches.runner_for_new_work()
    job_ids = batches.retry_failed(batch_id, project_id, runner)
    _dispatch(runner, batch_id, job_ids)
    return SpeechBatchResponse(**_status(batch_id, project_id))


@router.post("/{batch_id}/retry-failed", response_model=SpeechBatchResponse, status_code=202)
async def retry_failed(batch_id: str, payload: SpeechBatchProjectRequest) -> SpeechBatchResponse:
    """Speak again only the lines that failed or were stopped; finished lines are kept."""
    try:
        return await asyncio.to_thread(_retry, batch_id, payload.project_id)
    except Exception as error:
        raise _http_error(error, "Retrying the batch") from error


def _cancel(batch_id: str, project_id: str) -> SpeechBatchResponse:
    status = _status(batch_id, project_id)
    if status["status"] in batches.ACTIVE_STATUSES:
        batches.cancel_batch(batch_id, "Stopped before every line was spoken.")
    return SpeechBatchResponse(**_status(batch_id, project_id))


@router.post("/{batch_id}/cancel", response_model=SpeechBatchResponse)
async def cancel(batch_id: str, payload: SpeechBatchProjectRequest) -> SpeechBatchResponse:
    """Stop a batch. Lines being spoken right now finish and are kept; the rest are skipped."""
    try:
        return await asyncio.to_thread(_cancel, batch_id, payload.project_id)
    except Exception as error:
        raise _http_error(error, "Stopping the batch") from error
