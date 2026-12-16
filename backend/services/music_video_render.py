"""Rendering a music video's shots: the right model for each, in the background, saved as they finish.

The shots come from an applied shot plan and need their storyboard frame. ``render_state`` says
for each what would be made, how, and whether its video still fits the song.

Jobs run on threads inside the backend, without Redis. They are the ``generation_jobs`` and
``video_generation_batches`` the Shot List already shows. Every job costs money, so:

* a request is sent once, and what WaveSpeed calls it is saved straight away;
* after a restart, jobs WaveSpeed already has are picked up again and paid for once, while the
  ones that were still waiting are stopped for the user to start again;
* when the account is out of credit the rest of the batch stops.

This assumes one backend process, like the song analysis.
"""

import logging
import os
import queue
import threading
import time
from collections.abc import Callable, Iterable, Mapping, Sequence
from datetime import UTC, datetime
from functools import lru_cache
from typing import Any, TypeVar

from core.provider_errors import describe_error
from core.supabase_client import require_supabase_client
from core.supabase_records import as_record, as_records
from services.music_video_plan import plan_row, song_row
from services.music_video_references import list_references, remove_stored_file
from services.music_video_storyboard import IN_FILTER, song_shot
from services.shot_media import dance_clip, video_seconds, voice_clip
from services.shot_methods import (
    METHODS,
    MODELS,
    PRICES,
    RESOLUTIONS,
    clip_seconds,
    dance_offset,
    default_method,
    request_for,
    shot_prompt,
)
from services.song_analysis import SongBusyError
from services.storyboard_batch import _fetch_all, retry_delay_seconds, stops_batch
from services.wavespeed_service import (
    UnconfirmedSubmissionError,
    WaveSpeedServiceError,
    _download_file_bytes,
    get_prediction_result,
    store_shot_video,
    submit_prediction,
    upload_source_audio,
    upload_source_video,
)

logger = logging.getLogger(__name__)

T = TypeVar("T")

JOBS = "generation_jobs"
BATCHES = "video_generation_batches"
# Marks the batches and jobs rendered here, not by the Celery workers.
RUNNER = "song"
ACTIVE = ("queued", "running")
POLL_SECONDS = 5.0
# WaveSpeed has clips ready in minutes; after this long something is wrong with the job.
GIVE_UP_SECONDS = 3600.0
BUSY_RETRIES = 6
SAVE_TRIES = 4
SAVE_PAUSE_SECONDS = 3.0
# Two cuts this close are the same cut.
SAME_TIME = 0.02

STOPPED_MESSAGE = "The backend restarted before this video was started, so it wasn't made or charged. Render it again."
LOST_MESSAGE = (
    "The backend restarted while this video was being started, so WaveSpeed may be making it anyway. "
    "Check your WaveSpeed history before rendering it again."
)


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _rows_of(table: str, columns: str, **equal: str) -> list[dict[str, Any]]:
    def query(first: int, last: int) -> Any:
        found = require_supabase_client().table(table).select(columns)
        for column, value in equal.items():
            found = found.eq(column, value)
        return found.order("id").range(first, last)
    return _fetch_all(query)


def _update_job(job_id: str, changes: Mapping[str, Any], only_if: str | None = None) -> bool:
    query = require_supabase_client().table(JOBS).update(dict(changes)).eq("id", job_id)
    if only_if:
        query = query.eq("status", only_if)
    return bool(as_records(query.execute().data))


def _settings(row: Mapping[str, Any]) -> dict[str, Any]:
    return as_record(row.get("settings")) or {}


# ── The threads ──────────────────────────────────────────────────────────────

def _limit() -> int:
    """How many shots are rendered at the same time."""
    try:
        return max(1, int(os.getenv("SHOT_RENDER_CONCURRENCY", "6")))
    except ValueError:
        return 6


class _Renderer:
    """Renders jobs on a few threads, and knows which ones it still has."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: queue.SimpleQueue[str] = queue.SimpleQueue()
        self._live: set[str] = set()
        self._threads = 0

    def add(self, job_ids: Iterable[str]) -> None:
        with self._lock:
            for job_id in job_ids:
                if job_id not in self._live:
                    self._live.add(job_id)
                    self._jobs.put(job_id)
            while self._threads < min(_limit(), len(self._live)):
                self._threads += 1
                # Daemons, so waiting for a clip never keeps the backend from stopping.
                threading.Thread(target=self._work, name=f"shot-render-{self._threads}", daemon=True).start()

    def is_live(self, job_id: str) -> bool:
        with self._lock:
            return job_id in self._live

    def _work(self) -> None:
        while True:
            job_id = self._jobs.get()
            try:
                _render(job_id)
            except Exception:  # noqa: BLE001 - the thread has to survive for the next job
                logger.exception("Rendering job %s crashed", job_id)
            with self._lock:
                self._live.discard(job_id)
                if not self._live:
                    _source.cache_clear()


renderer = _Renderer()
# One render is started, stopped or recovered at a time.
_start_lock = threading.Lock()
_batch_lock = threading.Lock()
_source_lock = threading.Lock()


@lru_cache(maxsize=4)
def _source(url: str) -> bytes:
    return _download_file_bytes(url)


def _shared(url: str) -> bytes:
    """A song or dance video, downloaded once for all the shots that need it."""
    with _source_lock:
        return _source(url)


# ── Batches ──────────────────────────────────────────────────────────────────

def _settle_batch(batch_id: str) -> None:
    with _batch_lock:
        statuses = [job["status"] for job in _rows_of(JOBS, "id, status", batch_id=batch_id)]
        done, failed = statuses.count("complete"), statuses.count("failed")
        if any(status in ACTIVE for status in statuses):
            status = "running"
        elif done:
            status = "complete"
        else:
            status = "failed" if failed else "cancelled"
        require_supabase_client().table(BATCHES).update({
            "status": status, "completed_jobs": done, "failed_jobs": failed,
            "completed_at": None if status == "running" else _now(),
        }).eq("id", batch_id).execute()


def _active(table: str, columns: str, project_id: str, **equal: str) -> list[dict[str, Any]]:
    return [row for status in ACTIVE for row in _rows_of(table, columns, project_id=project_id, status=status, **equal)]


def _recover(project_id: str) -> None:
    """Take care of what this process doesn't know: it restarted while jobs were waiting or running."""
    batches = [batch for batch in _active(BATCHES, "id, settings", project_id) if _settings(batch).get("runner") == RUNNER]
    if not batches:
        return
    ids = {batch["id"] for batch in batches}
    jobs = [
        job for job in _active(JOBS, "id, batch_id, status, provider_result_url", project_id, kind="video")
        if job["batch_id"] in ids
    ]
    unknown = [job for job in jobs if not renderer.is_live(job["id"])]
    for job in unknown:
        if not job["provider_result_url"]:
            _update_job(job["id"], {
                "status": "failed", "error_message": STOPPED_MESSAGE if job["status"] == "queued" else LOST_MESSAGE,
            }, only_if=job["status"])
    renderer.add(job["id"] for job in unknown if job["provider_result_url"])
    for batch_id in {job["batch_id"] for job in unknown} | (ids - {job["batch_id"] for job in jobs}):
        _settle_batch(batch_id)


def recover(project_id: str) -> None:
    with _start_lock:
        _recover(project_id)


# ── What there is to render ──────────────────────────────────────────────────

def _assets_by_shot(project_id: str) -> dict[tuple[str, str], dict[str, Any]]:
    """The newest storyboard frame and video of every shot, by (shot id, role)."""
    newest: dict[tuple[str, str], dict[str, Any]] = {}
    for link in _rows_of("asset_links", "id, target_id, asset_id, role, created_at", project_id=project_id, target_type="shot"):
        key = (link["target_id"], link["role"])
        if key not in newest or str(link.get("created_at") or "") > str(newest[key].get("created_at") or ""):
            newest[key] = link
    ids = sorted({link["asset_id"] for link in newest.values()})
    assets: dict[str, dict[str, Any]] = {}
    for first in range(0, len(ids), IN_FILTER):
        found = require_supabase_client().table("assets").select("id, url, duration_seconds, metadata").in_(
            "id", ids[first:first + IN_FILTER]
        ).execute().data
        assets.update({asset["id"]: asset for asset in as_records(found)})
    return {key: assets[link["asset_id"]] for key, link in newest.items() if link["asset_id"] in assets}


def _outdated(shot: Mapping[str, Any], frame_url: str | None, chosen: str | None, video: Mapping[str, Any]) -> str | None:
    """Why a shot's video no longer fits it, or None when it does."""
    take = as_record((as_record(video.get("metadata")) or {}).get("take"))
    length = shot["end"] - shot["start"]
    if take is None:
        # Made somewhere else, so only its length is known.
        too_short = float(video.get("duration_seconds") or 0) < length - 0.5
        return "The shot is longer now than this video." if too_short else None
    if take["seconds"] < length - SAME_TIME:
        return "The shot is longer now than this video."
    if take["method"] == "lip_sync" and abs(take["start"] - shot["start"]) > SAME_TIME:
        return "The shot moved in the song, so the lips no longer match."
    if frame_url and take["frame_url"] != frame_url:
        return "The storyboard frame changed after this video was made."
    if chosen and chosen != take["method"]:
        return "You chose another way to make this shot."
    return None


def _state(project_id: str) -> tuple[dict[str, Any], dict[str, dict[str, Any]], dict[str, Any]]:
    """What the page shows, each shot's planned data by id, and the song."""
    song = song_row(project_id)
    dances = [reference for reference in list_references(project_id) if reference["kind"] == "motion"]
    dance_ids = {reference["id"] for reference in dances}
    titles = {scene["id"]: scene["title"] for scene in _rows_of("scenes", "id, title", project_id=project_id)}
    planned: dict[str, dict[str, Any]] = {}
    for row in _rows_of("shots", "id, scene_id, metadata", project_id=project_id):
        shot = song_shot(row)
        if shot:
            planned[row["id"]] = {**shot, "scene_id": row["scene_id"], "choice": as_record(row["metadata"].get("render")) or {}}
    assets = _assets_by_shot(project_id)
    jobs = {
        job["shot_id"]: job for job in sorted(
            _rows_of(JOBS, "id, shot_id, status, error_message, created_at", project_id=project_id, kind="video"),
            key=lambda job: str(job.get("created_at") or ""),
        )
    }

    shots: list[dict[str, Any]] = []
    for number, (shot_id, shot) in enumerate(sorted(planned.items(), key=lambda item: item[1]["start"]), start=1):
        chosen, dance_id = shot["choice"].get("method"), shot["choice"].get("dance_id")
        if chosen == "dance" and not dances:
            chosen = None
        frame, video = assets.get((shot_id, "storyboard")), assets.get((shot_id, "video"))
        frame_url = frame["url"] if frame else None
        message = _outdated(shot, frame_url, chosen, video) if video else None
        job = jobs.get(shot_id)
        if job and job["status"] in ACTIVE:
            status, message = "rendering" if job["status"] == "running" else "queued", None
        elif job and job["status"] == "failed" and (video is None or message):
            status, message = "failed", job["error_message"] or "The video couldn't be made."
        elif video:
            status = "outdated" if message else "complete"
        else:
            status = "ready" if frame_url else "no_frame"
        shots.append({
            "shot_id": shot_id, "scene_id": shot["scene_id"], "number": number, "section": titles.get(shot["scene_id"]) or "",
            **{field: shot[field] for field in ("start", "end", "type", "description", "shot_size", "characters")},
            "seconds": clip_seconds(shot),
            "method": chosen or default_method(shot, song["lyric_lines"], has_dance_video=bool(dances)),
            "chosen_method": chosen,
            "dance_id": dance_id if dance_id in dance_ids else dances[0]["id"] if dances else None,
            "frame_url": frame_url, "video_url": video["url"] if video else None,
            "status": status, "message": message,
        })
    return {
        "shots": shots, "prices": PRICES, "song_url": song["audio_url"], "has_vocals": bool(song["vocals_url"]),
        "dances": [{"id": dance["id"], "name": dance["name"], "url": dance["url"]} for dance in dances],
    }, planned, song


def render_state(project_id: str) -> dict[str, Any]:
    recover(project_id)
    return _state(project_id)[0]


def choose_method(project_id: str, shot_id: str, method: str | None, dance_id: str | None) -> dict[str, Any]:
    """Save how a shot is made; None goes back to what fits its type."""
    if method is not None and method not in METHODS:
        raise ValueError(f"A shot can be made with {', '.join(METHODS)}")
    dances = {reference["id"] for reference in list_references(project_id) if reference["kind"] == "motion"}
    if method == "dance" and not dances:
        raise ValueError("Add a dance video on the Song page first.")
    if dance_id is not None and dance_id not in dances:
        raise ValueError("That dance video isn't part of this project any more.")
    client = require_supabase_client()
    rows = as_records(
        client.table("shots").select("id, metadata").eq("id", shot_id).eq("project_id", project_id).execute().data
    )
    if not rows or not song_shot(rows[0]):
        raise LookupError("That shot isn't part of the video any more. Reload the page.")
    metadata = {**rows[0]["metadata"], "render": {"method": method, "dance_id": dance_id}}
    client.table("shots").update({"metadata": metadata}).eq("id", shot_id).execute()
    return _state(project_id)[0]


# ── Starting and stopping ────────────────────────────────────────────────────

def _wanted(shots: Sequence[dict[str, Any]], shot_ids: Sequence[str] | None) -> list[dict[str, Any]]:
    if shot_ids is None:
        wanted = [shot for shot in shots if shot["frame_url"] and shot["status"] != "complete"]
        if not wanted:
            raise ValueError("There is nothing to render: every shot with a storyboard frame has its video.")
        return wanted
    by_id = {shot["shot_id"]: shot for shot in shots}
    if not shot_ids or any(shot_id not in by_id for shot_id in shot_ids):
        raise LookupError("Those shots aren't part of the video any more. Reload the page.")
    wanted = [by_id[shot_id] for shot_id in dict.fromkeys(shot_ids)]
    undrawn = [str(shot["number"]) for shot in wanted if not shot["frame_url"]]
    if undrawn:
        raise ValueError(f"Draw the storyboard frame of shot {', '.join(undrawn)} first.")
    return wanted


def start_render(project_id: str, resolution: str, shot_ids: Sequence[str] | None = None) -> tuple[str, dict[str, Any]]:
    """Render the named shots, or every one that has a frame but no video that fits.

    Returns the batch's id and the new state.
    """
    if resolution not in RESOLUTIONS:
        raise ValueError(f"The resolution must be one of {', '.join(RESOLUTIONS)}")
    with _start_lock:
        _recover(project_id)
        if _active(BATCHES, "id", project_id):
            raise SongBusyError("Videos of this project are already being made. Wait for them or stop them first.")
        state, planned, song = _state(project_id)
        wanted = _wanted(state["shots"], shot_ids)
        plan = plan_row(project_id)
        look = plan["look"] if plan else ""
        dances = {dance["id"]: dance["url"] for dance in state["dances"]}

        def media_url(shot: Mapping[str, Any]) -> str | None:
            if shot["method"] == "lip_sync":
                return song["vocals_url"] or song["audio_url"]
            return dances[shot["dance_id"]] if shot["method"] == "dance" else None

        client = require_supabase_client()
        batch_id = as_records(client.table(BATCHES).insert({
            "project_id": project_id, "model": "alibaba/happywan", "status": "queued", "total_jobs": len(wanted),
            "settings": {"runner": RUNNER, "resolution": resolution},
        }).execute().data)[0]["id"]
        jobs = as_records(client.table(JOBS).insert([{
            "project_id": project_id, "shot_id": shot["shot_id"], "batch_id": batch_id, "kind": "video", "status": "queued",
            "model": MODELS[shot["method"]],
            "prompt": shot_prompt(shot["method"], planned[shot["shot_id"]], look, song["bpm"]),
            "settings": {
                "runner": RUNNER, "method": shot["method"], "resolution": resolution, "start": shot["start"],
                "seconds": shot["seconds"], "frame_url": shot["frame_url"], "media_url": media_url(shot),
            },
        } for shot in wanted]).execute().data)
        renderer.add(job["id"] for job in jobs)
    return batch_id, _state(project_id)[0]


def stop_render(project_id: str) -> dict[str, Any]:
    """Cancel what hasn't been sent yet. WaveSpeed finishes, and charges for, what it already has."""
    with _start_lock:
        _recover(project_id)
        batches = set()
        for job in _rows_of(JOBS, "id, batch_id, settings", project_id=project_id, kind="video", status="queued"):
            if _settings(job).get("runner") == RUNNER and _update_job(job["id"], {"status": "cancelled"}, only_if="queued"):
                batches.add(job["batch_id"])
        for batch_id in batches:
            _settle_batch(batch_id)
    return _state(project_id)[0]


def retry_failed(project_id: str, batch_id: str) -> str:
    """Render a batch's failed shots again, as the Shot List's Retry asks; returns the new batch's id."""
    batches = _rows_of(BATCHES, "id, settings", id=batch_id, project_id=project_id)
    failed = [job["shot_id"] for job in _rows_of(JOBS, "id, shot_id", batch_id=batch_id, status="failed") if job["shot_id"]]
    if not batches or not failed:
        raise ValueError("This batch has no failed shot videos to retry")
    return start_render(project_id, _settings(batches[0])["resolution"], failed)[0]


# ── One job ──────────────────────────────────────────────────────────────────

def _insist(work: Callable[[], T]) -> T:
    """Try again after a short break: losing the connection now would lose a clip that is paid for."""
    for attempt in range(1, SAVE_TRIES):
        try:
            return work()
        except Exception:  # noqa: BLE001 - the last try reports what is wrong
            logger.warning("Trying again after a failed save", exc_info=True)
            time.sleep(SAVE_PAUSE_SECONDS * attempt)
    return work()


def _media_for(settings: Mapping[str, Any]) -> str | None:
    """The URL of the voice or the dance cut to this shot, stored just for this job."""
    start, seconds = settings["start"], settings["seconds"]
    if settings["method"] == "lip_sync":
        return upload_source_audio(voice_clip(_shared(settings["media_url"]), start, seconds), "voice.wav", "audio/wav")
    if settings["method"] == "dance":
        video = _shared(settings["media_url"])
        length = video_seconds(video)
        clip = dance_clip(video, dance_offset(start, seconds, length), seconds, length)
        return upload_source_video(clip, "dance.mp4", "video/mp4")
    return None


def _submit(job: Mapping[str, Any], settings: dict[str, Any]) -> str:
    """Send the job to WaveSpeed and note what it is called there; returns where to ask for it."""
    settings["own_media"] = _media_for(settings)
    model, payload = request_for(
        settings["method"], frame_url=settings["frame_url"], prompt=job["prompt"], seconds=settings["seconds"],
        resolution=settings["resolution"], media_url=settings["own_media"],
    )
    attempt = 0
    while True:
        try:
            prediction_id, result_url = submit_prediction(model, payload)
            break
        except WaveSpeedServiceError as error:
            # 429 is a clear no: nothing was started, so asking again is safe. Nothing else is.
            if error.status != 429 or attempt == BUSY_RETRIES:
                raise
            time.sleep(retry_delay_seconds(attempt))
            attempt += 1
    _insist(lambda: _update_job(job["id"], {
        "provider_prediction_id": prediction_id, "provider_result_url": result_url, "settings": settings, "attempt_count": 1,
    }))
    return result_url


def _wait_for(result_url: str) -> str:
    """The URL of the finished clip. Being unable to ask is not a failure: the job goes on without us."""
    deadline = time.monotonic() + GIVE_UP_SECONDS
    while time.monotonic() < deadline:
        try:
            result = get_prediction_result(result_url)
        except WaveSpeedServiceError as error:
            if error.status is not None and 400 <= error.status < 500 and error.status != 429:
                raise
            time.sleep(POLL_SECONDS * 2)
            continue
        status = str(result.get("status") or "").lower()
        if status == "completed":
            outputs = result.get("outputs")
            if isinstance(outputs, list) and outputs and isinstance(outputs[0], str):
                return outputs[0]
            raise WaveSpeedServiceError("WaveSpeed finished without a video.")
        if status in {"failed", "cancelled", "timeout", "deleted"}:
            reason = str(result.get("error") or f"the job was {status}")
            raise WaveSpeedServiceError(f"WaveSpeed couldn't make this video: {reason}", provider_message=reason)
        time.sleep(POLL_SECONDS)
    raise WaveSpeedServiceError("WaveSpeed took more than an hour for this video. Look for it in your WaveSpeed history.")


def _save_video(job: Mapping[str, Any], settings: Mapping[str, Any], output_url: str) -> None:
    content = _insist(lambda: _download_file_bytes(output_url))
    try:
        length = round(video_seconds(content), 3)
    except Exception:  # noqa: BLE001 - the clip is fine without its exact length
        logger.warning("Could not measure the video of job %s", job["id"], exc_info=True)
        length = settings["seconds"]
    project_id, shot_id, batch_id = job["project_id"], job["shot_id"], job["batch_id"]
    url, path = _insist(lambda: store_shot_video(content, project_id, shot_id, batch_id))
    client = require_supabase_client()
    take = {key: settings[key] for key in ("method", "start", "seconds", "resolution", "frame_url")}
    note = {"batch_id": batch_id, "generation_job_id": job["id"]}
    asset = _insist(lambda: as_records(client.table("assets").insert({
        "project_id": project_id, "type": "video", "source": "generation", "name": f"Shot video {shot_id}", "url": url,
        "storage_path": path, "mime_type": "video/mp4", "size_bytes": len(content), "duration_seconds": length,
        "metadata": {**note, "take": take},
    }).execute().data))[0]
    _insist(lambda: client.table("asset_links").insert({
        "project_id": project_id, "asset_id": asset["id"], "target_type": "shot", "target_id": shot_id, "role": "video",
        "metadata": note,
    }).execute())
    _insist(lambda: client.table("generation_outputs").insert({
        "generation_job_id": job["id"], "asset_id": asset["id"], "selected": True,
    }).execute())


def _fail(job: Mapping[str, Any], message: str) -> None:
    _insist(lambda: _update_job(job["id"], {"status": "failed", "error_message": message, "completed_at": _now()}))


def _render(job_id: str) -> None:
    rows = as_records(require_supabase_client().table(JOBS).select("*").eq("id", job_id).execute().data)
    if not rows:
        return
    job = rows[0]
    settings = _settings(job)
    result_url = job.get("provider_result_url")
    # Claimed in one step, so a job that is being stopped is never sent.
    if not result_url and not _update_job(job_id, {"status": "running"}, only_if="queued"):
        return
    try:
        if not result_url:
            result_url = _submit(job, settings)
        _save_video(job, settings, _wait_for(result_url))
        _insist(lambda: _update_job(job_id, {"status": "complete", "error_message": None, "completed_at": _now()}))
    except UnconfirmedSubmissionError as error:
        # Its own words: "try again" would be the wrong advice here.
        _fail(job, str(error))
    except Exception as error:  # noqa: BLE001 - every failure is shown on its shot
        logger.warning("Rendering shot %s failed", job["shot_id"], exc_info=True)
        message = describe_error(error)
        _fail(job, message)
        if stops_batch(error):
            for waiting in _rows_of(JOBS, "id", batch_id=job["batch_id"], status="queued"):
                _update_job(waiting["id"], {"status": "failed", "error_message": message}, only_if="queued")
    finally:
        if settings.get("own_media"):
            remove_stored_file(settings["own_media"])
        _insist(lambda: _settle_batch(job["batch_id"]))
