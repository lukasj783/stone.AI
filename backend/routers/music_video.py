"""Music videos: the song with its analysis, the references, the shot plan and the shots' videos."""

import asyncio
import logging
from collections.abc import Callable
from typing import Any, TypeVar
from uuid import UUID

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from schemas.music_video import (
    AnalyseSongRequest,
    ApplyPlanRequest,
    ApplyPlanResponse,
    ChooseMethodRequest,
    CurrentPlanResponse,
    MusicVideoInputsResponse,
    MusicVideoReference,
    PlanResponse,
    PlanShotsRequest,
    ReferenceKind,
    RenameReferenceRequest,
    RenderShotsRequest,
    SavePlanRequest,
    SaveSongRequest,
    ShotVideosResponse,
    SongResponse,
)
from routers.script_engine import compile_project_script, save_compiled_script
from services import music_video_plan as plans
from services import music_video_references as references
from services import music_video_render as videos
from services import song_analysis as songs
from services.music_video_storyboard import apply_plan

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/music-video", tags=["music-video"])

T = TypeVar("T")

# What an error about a missing table or column names, and the migration that adds it.
MIGRATIONS = (
    (("music_video_",), "music video songs", "20261215090000_music_video_songs.sql"),
    (("video_generation_batches", "batch_id", "provider_", "attempt_count"), "shot videos", "20261215100000_shot_videos.sql"),
)


def missing_migration_message(error: Exception) -> str | None:
    """Which migration to run, when that is why a request failed."""
    text = str(error)
    if not any(sign in text for sign in ("does not exist", "Could not find", "PGRST204", "PGRST205", "42P01", "42703")):
        return None
    for names, subject, file in MIGRATIONS:
        if any(name in text for name in names):
            return (
                f"The database isn't set up for {subject} yet. Run supabase/migrations/{file} "
                "in the Supabase SQL editor, then try again."
            )
    return None


async def _run(action: str, work: Callable[[], T]) -> T:
    try:
        return await asyncio.to_thread(work)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except songs.SongBusyError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except Exception as error:
        message = missing_migration_message(error)
        if message:
            raise HTTPException(status_code=503, detail=message) from error
        logger.exception("%s failed", action)
        raise HTTPException(status_code=500, detail=f"{action} failed: {error}") from error


@router.get("/{project_id}", response_model=MusicVideoInputsResponse)
async def get_inputs(project_id: UUID) -> Any:
    """The project's song map and references; poll it while the song's status is ``running``."""
    return await _run("Loading the song", lambda: {
        "song": songs.get_song(str(project_id)), "references": references.list_references(str(project_id)),
    })


@router.post("/{project_id}/song", response_model=SongResponse)
async def upload_song(
    project_id: UUID, file: UploadFile = File(...), lyrics: str = Form(""), language: str = Form(""),
) -> Any:
    """Store the song and start analysing it in the background."""
    content = await file.read(songs.MAX_SONG_BYTES + 1)
    return await _run("Uploading the song", lambda: songs.add_song(
        str(project_id), filename=file.filename or "", content=content, lyrics=lyrics, language=language.strip() or None,
    ))


@router.post("/{project_id}/song/analyse", response_model=SongResponse)
async def analyse_song(project_id: UUID, payload: AnalyseSongRequest) -> Any:
    return await _run("Analysing the song", lambda: songs.analyse_again(
        str(project_id), payload.steps, payload.language, payload.director_note,
    ))


@router.patch("/{project_id}/song", response_model=SongResponse)
async def save_song(project_id: UUID, payload: SaveSongRequest) -> Any:
    """Save corrections to the song map; ``confirmed`` marks it as checked by the user."""
    edits = payload.model_dump(exclude={"run_id"}, exclude_none=True)
    return await _run("Saving the song", lambda: songs.save_song(str(project_id), payload.run_id, edits))


@router.get("/{project_id}/plan", response_model=CurrentPlanResponse)
async def get_plan(project_id: UUID) -> Any:
    """The shot plan; poll it while its status is ``running``."""
    return await _run("Loading the shot plan", lambda: {"plan": plans.get_plan(str(project_id))})


@router.post("/{project_id}/plan", response_model=PlanResponse)
async def plan_shots(project_id: UUID, payload: PlanShotsRequest) -> Any:
    """Cut the confirmed song into shots and have every one of them planned, in the background."""
    return await _run("Planning the shots", lambda: plans.start_planning(str(project_id), payload.pacing, payload.note))


@router.patch("/{project_id}/plan", response_model=PlanResponse)
async def save_plan(project_id: UUID, payload: SavePlanRequest) -> Any:
    edits = payload.model_dump(exclude={"plan_id"}, exclude_none=True)
    return await _run("Saving the shot plan", lambda: plans.save_plan(str(project_id), payload.plan_id, edits))


def _apply(project_id: str, payload: ApplyPlanRequest) -> dict[str, Any]:
    # A render the backend lost in a restart must not count as still running.
    videos.recover(project_id)
    result = apply_plan(project_id, payload.plan_id, confirmed=payload.confirmed)
    if result["applied"]:
        try:
            save_compiled_script(compile_project_script(project_id))
        except Exception:  # noqa: BLE001 - only the Script page's printable version is missing
            logger.warning("Could not compile the script of project %s", project_id, exc_info=True)
    return result


@router.post("/{project_id}/plan/apply", response_model=ApplyPlanResponse)
async def apply_shot_plan(project_id: UUID, payload: ApplyPlanRequest) -> Any:
    """Make the project's cast, scenes and shots match the plan."""
    return await _run("Creating the scenes", lambda: _apply(str(project_id), payload))


@router.get("/{project_id}/videos", response_model=ShotVideosResponse)
async def get_videos(project_id: UUID) -> Any:
    """Every planned shot with its frame, its video and how it is made; poll it while shots are rendering."""
    return await _run("Loading the video clips", lambda: videos.render_state(str(project_id)))


@router.post("/{project_id}/videos", response_model=ShotVideosResponse, status_code=202)
async def render_videos(project_id: UUID, payload: RenderShotsRequest) -> Any:
    """Render shots in the background. Paid: one WaveSpeed job for each."""
    return await _run("Rendering the shots", lambda: videos.start_render(
        str(project_id), payload.resolution, payload.shot_ids,
    )[1])


@router.post("/{project_id}/videos/stop", response_model=ShotVideosResponse)
async def stop_videos(project_id: UUID) -> Any:
    return await _run("Stopping the render", lambda: videos.stop_render(str(project_id)))


@router.patch("/{project_id}/videos/{shot_id}", response_model=ShotVideosResponse)
async def choose_video_method(project_id: UUID, shot_id: UUID, payload: ChooseMethodRequest) -> Any:
    return await _run("Saving the choice", lambda: videos.choose_method(
        str(project_id), str(shot_id), payload.method, payload.dance_id,
    ))


@router.post("/{project_id}/references", response_model=MusicVideoReference)
async def add_reference(project_id: UUID, kind: ReferenceKind = Form(...), file: UploadFile = File(...)) -> Any:
    content = await file.read(references.MAX_VIDEO_BYTES + 1)
    return await _run("Uploading the reference", lambda: references.add_reference(
        str(project_id), kind=kind, filename=file.filename or "", content=content,
    ))


@router.patch("/{project_id}/references/{reference_id}", response_model=MusicVideoReference)
async def rename_reference(project_id: UUID, reference_id: UUID, payload: RenameReferenceRequest) -> Any:
    return await _run("Renaming the reference", lambda: references.rename_reference(
        str(project_id), str(reference_id), payload.name,
    ))


@router.delete("/{project_id}/references/{reference_id}", status_code=204)
async def remove_reference(project_id: UUID, reference_id: UUID) -> None:
    await _run("Removing the reference", lambda: references.remove_reference(str(project_id), str(reference_id)))
