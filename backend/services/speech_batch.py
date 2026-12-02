"""Generate All Speech at Once: every scene's narration and dialogue in one background batch.

A batch has one ``generation_jobs`` row (kind 'voice') per script line that has no clip yet or
whose clip no longer matches its text or voice. Each job is one ElevenLabs request, so the
speech worker's concurrency (ELEVENLABS_MAX_CONCURRENCY) is how many lines are spoken at the
same time across the whole project. Lines run on the ``speech`` Celery queue when Redis and a
speech worker are running, otherwise on worker threads inside the backend
(services/speech_local_runner.py), like storyboard batches.

ElevenLabs answering "too many requests" is retried after a pause; an empty quota or a
rejected key stops the batch, since every other line would fail the same way.
"""

import logging
import time
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from typing import Any

from core.config import get_settings
from core.supabase_client import require_supabase_client
from core.supabase_records import as_record, as_records
from services.elevenlabs_client import ElevenLabsError, get_quota
from services.storyboard_batch import (
    _redis_reachable,
    batch_outcome,
    describe_failure,
    is_retryable,
    retry_delay_seconds,
    stops_batch,
)
from services.voice_generation import (
    PlannedLine,
    missing_voice_message,
    missing_voices,
    plan_project_lines,
    voice_one_line,
)

logger = logging.getLogger(__name__)

SPEECH_QUEUE = "speech"
RUNNER_CELERY = "celery"
RUNNER_LOCAL = "local"
ACTIVE_STATUSES = ("queued", "running")
TERMINAL_JOB_STATUSES = {"complete", "failed", "cancelled"}
LINE_MAX_RETRIES = 6
JOB_INSERT_CHUNK = 500
PAGE = 1000
FAILURES_SHOWN = 50

# A line is retried after 4, 8, 16... seconds (capped at a minute) while ElevenLabs is busy.
RetryLater = Callable[[BaseException, float], None]


class SpeechBatchError(ValueError):
    """A batch request that cannot be done as asked (shown to people as a 400/409)."""


class SpeechQueueUnavailable(RuntimeError):
    """Redis or the speech worker isn't running and the in-backend fallback is turned off."""


def line_retry_delay(attempt: int) -> float:
    return retry_delay_seconds(attempt, base=4.0, cap=60.0)


# --- Planning ------------------------------------------------------------------------------


def lines_to_voice(lines: Sequence[PlannedLine]) -> list[PlannedLine]:
    """Lines with no clip yet, or whose clip was made from other text or another voice."""
    return [line for line in lines if not line.audio_url or line.is_stale]


def _quota_numbers(estimated: int) -> tuple[int | None, int]:
    """(characters left this period or None when the key can't read it, characters missing)."""
    api_key = get_settings().elevenlabs_api_key
    if not api_key:
        return None, 0
    try:
        quota = get_quota(api_key=api_key)
    except ElevenLabsError as error:
        logger.info("Could not read the ElevenLabs quota: %s", error)
        return None, 0
    shortfall = 0 if quota.can_extend else max(0, estimated - quota.remaining)
    return quota.remaining, shortfall


def batch_preflight(project_id: str) -> dict[str, Any]:
    """What 'Generate speech for all scenes at once' would do now, shown before anything is spent."""
    lines = plan_project_lines(project_id)
    todo = lines_to_voice(lines)
    estimated = sum(len(line.text) for line in todo)
    remaining, shortfall = _quota_numbers(estimated)
    return {
        "project_id": project_id,
        "total_lines": len(lines),
        "lines_to_voice": len(todo),
        "lines_skipped": len(lines) - len(todo),
        "scenes_to_voice": len({line.scene_id for line in todo}),
        "estimated_characters": estimated,
        "missing_voices": missing_voices(todo),
        "quota_remaining": remaining,
        "quota_shortfall": shortfall,
        "concurrency": get_settings().elevenlabs_max_concurrency,
        "lines": todo,
    }


# --- Runner choice -------------------------------------------------------------------------


RUNNER_CHECK_SECONDS = 30.0
_runner_cache: tuple[float, str] | None = None


def _speech_worker_running() -> bool:
    from core.celery_app import celery_app

    try:
        replies = celery_app.control.inspect(timeout=1.0).active_queues() or {}
    except Exception:  # noqa: BLE001 - any broker problem means Celery can't be used now
        return False
    return any(queue.get("name") == SPEECH_QUEUE for queues in replies.values() for queue in queues or [])


def choose_runner() -> str:
    """Celery when Redis and a speech worker run, otherwise the in-backend fallback (cached briefly)."""
    global _runner_cache
    now = time.monotonic()
    if _runner_cache and now - _runner_cache[0] < RUNNER_CHECK_SECONDS:
        return _runner_cache[1]
    runner = RUNNER_CELERY if _redis_reachable() and _speech_worker_running() else RUNNER_LOCAL
    _runner_cache = (now, runner)
    return runner


def runner_for_new_work() -> str:
    runner = choose_runner()
    if runner == RUNNER_LOCAL and not get_settings().storyboard_fallback:
        raise SpeechQueueUnavailable(
            "Redis or the speech worker isn't running, and STORYBOARD_FALLBACK is off, so speech can only be "
            "generated through Celery. Start Redis and the workers (python run_storyboard_workers.py), then try again."
        )
    return runner


# --- Database ------------------------------------------------------------------------------


def _fetch_all(query: Callable[[int, int], Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    while True:
        page = as_records(query(len(rows), len(rows) + PAGE - 1).execute().data)
        rows.extend(page)
        if len(page) < PAGE:
            return rows


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _batch_jobs(batch_id: str) -> list[dict[str, Any]]:
    supabase = require_supabase_client()
    return _fetch_all(lambda start, end: supabase.table("generation_jobs").select(
        "id, scene_id, status, settings, error_message, created_at"
    ).eq("speech_batch_id", batch_id).order("created_at").range(start, end))


def active_batch_id(project_id: str) -> str | None:
    rows = as_records(require_supabase_client().table("speech_batches").select("id").eq(
        "project_id", project_id
    ).in_("status", list(ACTIVE_STATUSES)).order("created_at", desc=True).limit(1).execute().data)
    return str(rows[0]["id"]) if rows else None


def create_batch(project_id: str, runner: str) -> tuple[str, list[str]]:
    """Create the batch and one queued job per line to voice. Returns (batch id, job ids in script order)."""
    if active_batch_id(project_id):
        raise SpeechBatchError("Speech is already being generated for this project. Wait for that run to finish or stop it first.")
    plan = batch_preflight(project_id)
    if plan["missing_voices"]:
        raise SpeechBatchError(missing_voice_message(plan["missing_voices"]))
    todo: list[PlannedLine] = plan["lines"]
    if not todo:
        raise SpeechBatchError("Every line already has up-to-date audio.")

    settings = get_settings()
    supabase = require_supabase_client()
    batch_rows = as_records(supabase.table("speech_batches").insert({
        "project_id": project_id,
        "model": settings.elevenlabs_model,
        "settings": {
            "runner": runner,
            "estimated_characters": plan["estimated_characters"],
            "skipped_lines": plan["lines_skipped"],
        },
        "status": "queued",
        "total_lines": len(todo),
    }).execute().data)
    if not batch_rows:
        raise RuntimeError("Failed to create the speech batch")
    batch_id = str(batch_rows[0]["id"])

    job_ids: list[str] = []
    try:
        for start in range(0, len(todo), JOB_INSERT_CHUNK):
            rows = as_records(supabase.table("generation_jobs").insert([
                {
                    "project_id": project_id,
                    "scene_id": line.scene_id,
                    "speech_batch_id": batch_id,
                    "kind": "voice",
                    "model": settings.elevenlabs_model,
                    "settings": {"block_id": line.block_id, "speaker": line.speaker, "order": start + offset},
                    "status": "queued",
                }
                for offset, line in enumerate(todo[start:start + JOB_INSERT_CHUNK])
            ]).execute().data)
            job_ids.extend(str(row["id"]) for row in sorted(rows, key=lambda row: (as_record(row.get("settings")) or {}).get("order", 0)))
    except Exception:
        fail_batch(batch_id, "Failed to create the line jobs for this batch")
        raise
    if len(job_ids) != len(todo):
        fail_batch(batch_id, "Failed to create the line jobs for this batch")
        raise RuntimeError("Failed to create the line jobs for this batch")
    return batch_id, job_ids


def load_job(job_id: str) -> dict[str, Any] | None:
    rows = as_records(require_supabase_client().table("generation_jobs").select(
        "id, project_id, scene_id, speech_batch_id, settings, status"
    ).eq("id", job_id).limit(1).execute().data)
    return rows[0] if rows else None


def batch_runner(batch_id: str) -> str:
    rows = as_records(require_supabase_client().table("speech_batches").select("settings").eq(
        "id", batch_id).limit(1).execute().data)
    settings = (as_record(rows[0].get("settings")) if rows else None) or {}
    return str(settings.get("runner") or RUNNER_CELERY)


def set_batch_runner(batch_id: str, runner: str) -> None:
    supabase = require_supabase_client()
    rows = as_records(supabase.table("speech_batches").select("settings").eq("id", batch_id).limit(1).execute().data)
    settings = (as_record(rows[0].get("settings")) if rows else None) or {}
    supabase.table("speech_batches").update({"settings": {**settings, "runner": runner}}).eq("id", batch_id).execute()


def runs_on_celery(job_id: str) -> bool:
    """False when the job's batch moved to the in-backend fallback, so a leftover Celery task skips it."""
    job = load_job(job_id)
    batch_id = job.get("speech_batch_id") if job else None
    return not isinstance(batch_id, str) or batch_runner(batch_id) == RUNNER_CELERY


def _update_job(job_id: str, values: dict[str, Any], *, only_if: Sequence[str]) -> None:
    require_supabase_client().table("generation_jobs").update(values).eq("id", job_id).in_("status", list(only_if)).execute()


def set_job_failed(job_id: str, message: str) -> None:
    _update_job(job_id, {"status": "failed", "error_message": message}, only_if=ACTIVE_STATUSES)


def cancel_batch(batch_id: str, message: str | None = None, *, status: str = "cancelled") -> None:
    """Stop a batch: lines not finished yet are cancelled. A line being spoken right now still finishes."""
    supabase = require_supabase_client()
    supabase.table("generation_jobs").update({"status": "cancelled", "error_message": message}).eq(
        "speech_batch_id", batch_id).in_("status", list(ACTIVE_STATUSES)).execute()
    supabase.table("speech_batches").update({
        "status": status, "error_message": message, "completed_at": _now(),
    }).eq("id", batch_id).execute()


def fail_batch(batch_id: str, message: str) -> None:
    cancel_batch(batch_id, message, status="failed")


def _settle_if_done(batch_id: str) -> None:
    """Update the batch's status once no line is left to run (cheap check first)."""
    open_jobs = as_records(require_supabase_client().table("generation_jobs").select("id").eq(
        "speech_batch_id", batch_id).in_("status", list(ACTIVE_STATUSES)).limit(1).execute().data)
    if not open_jobs:
        batch_status(batch_id)


def batch_status(batch_id: str, project_id: str | None = None) -> dict[str, Any]:
    """Progress of a batch, worked out from its line jobs; settles the stored status when done."""
    supabase = require_supabase_client()
    query = supabase.table("speech_batches").select("*").eq("id", batch_id)
    if project_id:
        query = query.eq("project_id", project_id)
    rows = as_records(query.limit(1).execute().data)
    if not rows:
        raise SpeechBatchError("Speech batch was not found in this project")
    batch = rows[0]
    jobs = _batch_jobs(batch_id)
    statuses = [str(job.get("status") or "queued") for job in jobs]

    scenes: dict[str, dict[str, Any]] = {}
    failures: list[dict[str, Any]] = []
    characters = 0
    for job, status in zip(jobs, statuses):
        settings = as_record(job.get("settings")) or {}
        scene_id = str(job.get("scene_id") or "")
        scene = scenes.setdefault(scene_id, {"scene_id": scene_id, "total_lines": 0, "completed_lines": 0, "failed_lines": 0})
        scene["total_lines"] += 1
        if status == "complete":
            scene["completed_lines"] += 1
            characters += int(settings.get("characters") or 0)
        elif status == "failed":
            scene["failed_lines"] += 1
            if len(failures) < FAILURES_SHOWN:
                failures.append({"scene_id": scene_id, "block_id": str(settings.get("block_id") or ""),
                                 "message": str(job.get("error_message") or "Failed")})

    stored = str(batch.get("status") or "queued")
    status = stored
    if stored in ACTIVE_STATUSES:
        status = batch_outcome(statuses)
        if status != stored:
            supabase.table("speech_batches").update({
                "status": status, "completed_at": None if status in ACTIVE_STATUSES else _now(),
            }).eq("id", batch_id).in_("status", list(ACTIVE_STATUSES)).execute()

    batch_settings = as_record(batch.get("settings")) or {}
    return {
        "batch_id": batch_id,
        "project_id": str(batch["project_id"]),
        "status": status,
        "model": batch.get("model"),
        "error_message": batch.get("error_message"),
        "total_lines": len(jobs),
        "completed_lines": statuses.count("complete"),
        "failed_lines": statuses.count("failed"),
        "cancelled_lines": statuses.count("cancelled"),
        "characters_used": characters,
        "estimated_characters": int(batch_settings.get("estimated_characters") or 0),
        "runner": str(batch_settings.get("runner") or RUNNER_CELERY),
        "created_at": batch.get("created_at"),
        "completed_at": batch.get("completed_at"),
        "scenes": list(scenes.values()),
        "failures": failures,
    }


def retry_failed(batch_id: str, project_id: str, runner: str) -> list[str]:
    """Queue the failed and stopped lines of a finished batch again; returns their job ids."""
    status = batch_status(batch_id, project_id)
    if status["status"] in ACTIVE_STATUSES:
        raise SpeechBatchError("This batch is still running. Retry once it has finished.")
    job_ids = [str(job["id"]) for job in _batch_jobs(batch_id) if job.get("status") in {"failed", "cancelled"}]
    if not job_ids:
        raise SpeechBatchError("This batch has nothing that failed to retry.")
    supabase = require_supabase_client()
    for start in range(0, len(job_ids), JOB_INSERT_CHUNK):
        supabase.table("generation_jobs").update({"status": "queued", "error_message": None, "completed_at": None}).in_(
            "id", job_ids[start:start + JOB_INSERT_CHUNK]).execute()
    supabase.table("speech_batches").update({"status": "running", "error_message": None, "completed_at": None}).eq(
        "id", batch_id).execute()
    set_batch_runner(batch_id, runner)
    return job_ids


# --- The per-line step (shared by the Celery task and the in-backend runner) ---------------


def _retried(error: BaseException, attempt: int, retry_later: RetryLater) -> bool:
    if is_retryable(error) and attempt < LINE_MAX_RETRIES:
        retry_later(error, line_retry_delay(attempt))
        return True
    return False


def run_line_step(job_id: str, attempt: int, retry_later: RetryLater) -> None:
    """Speak one line of a batch. Busy-provider errors are retried later; others fail the line."""
    try:
        job = load_job(job_id)
        if job is None or job.get("status") in TERMINAL_JOB_STATUSES:
            return  # stopped, or a repeated delivery of a finished line
        _update_job(job_id, {"status": "running"}, only_if=ACTIVE_STATUSES)
    except Exception as error:
        if _retried(error, attempt, retry_later):
            return
        raise
    settings = as_record(job.get("settings")) or {}
    raw_batch_id = job.get("speech_batch_id")
    batch_id = raw_batch_id if isinstance(raw_batch_id, str) else None

    try:
        result = voice_one_line(str(job["project_id"]), str(job["scene_id"]), str(settings.get("block_id") or ""))
    except Exception as error:  # noqa: BLE001 - every failure is stored on the line's job
        if _retried(error, attempt, retry_later):
            return
        message = describe_failure(error)
        logger.warning("Speech line %s failed: %s", settings.get("block_id"), message)
        set_job_failed(job_id, message)
        if batch_id and stops_batch(error):
            fail_batch(batch_id, message)  # out of quota or a rejected key: every other line would fail too
        elif batch_id:
            _settle_if_done(batch_id)
        return

    _update_job(job_id, {
        "status": "complete", "error_message": None, "completed_at": _now(),
        "settings": {**settings, "outcome": result["outcome"], "characters": result["characters"]},
    }, only_if=ACTIVE_STATUSES)
    if batch_id:
        _settle_if_done(batch_id)
