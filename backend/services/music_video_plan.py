"""A music video's shot plan: making it in the background, showing it, saving the user's edits.

Planning cuts the song into shots (services/shot_cuts.py) and has the text model fill them
(services/music_video_planner.py) on a worker thread. Every plan has its own ``plan_id``; a
run and an edit only write while the row still carries theirs. When planning fails, the plan
made before stays as it was.

Turning the plan into scenes and shots happens in services/music_video_storyboard.py.
"""

import logging
import uuid
from collections.abc import Mapping
from typing import Any

from core.provider_errors import describe_error
from core.supabase_client import require_supabase_client
from core.supabase_records import as_records
from services.music_director import song_fingerprint
from services.music_video_planner import clean_entities, clean_shot, clean_text, name_key, plan_shots
from services.music_video_references import list_references
from services.shot_cuts import DEFAULT_PACING, PACING_SECONDS, check_shot_times, cut_song
from services.song_analysis import PLANS, SONGS, SongBusyError, SongNotFoundError, is_live, start_run

logger = logging.getLogger(__name__)

CONTENT = ("concept", "look", "characters", "places", "objects", "shots")
REFERENCE_KINDS = {"characters": "character", "places": "location", "objects": "object"}
# Where the project keeps its own people, places and objects, and the column describing them.
ENTITY_TABLES = {
    "characters": ("characters", "appearance"),
    "places": ("environments", "description"),
    "objects": ("props", "description"),
}
MAX_NOTE_CHARS = 2000
INTERRUPTED_MESSAGE = "Planning stopped because the backend restarted. Plan the shots again."
STALE_MESSAGE = "The shots were planned again since you opened this page. Reload it, then edit."


def song_row(project_id: str) -> dict[str, Any]:
    rows = as_records(
        require_supabase_client().table(SONGS).select("*").eq("project_id", project_id).limit(1).execute().data
    )
    if not rows:
        raise SongNotFoundError("This project has no song yet. Upload one first.")
    return rows[0]


def plan_row(project_id: str) -> dict[str, Any] | None:
    rows = as_records(
        require_supabase_client().table(PLANS).select("*").eq("project_id", project_id).limit(1).execute().data
    )
    return rows[0] if rows else None


def plan_view(row: Mapping[str, Any], song: Mapping[str, Any]) -> dict[str, Any]:
    view = {key: value for key, value in row.items() if key != "based_on"}
    view["is_outdated"] = bool(row["shots"]) and row["based_on"] != song_fingerprint(song)
    if row["status"] == "running" and not is_live(row["plan_id"]):
        view.update(status="failed", error_message=INTERRUPTED_MESSAGE)
    return view


def get_plan(project_id: str) -> dict[str, Any] | None:
    row = plan_row(project_id)
    return plan_view(row, song_row(project_id)) if row else None


def known_entities(project_id: str) -> dict[str, list[tuple[str, str]]]:
    """(name, description) of what the project and the Song page's references already have."""
    client = require_supabase_client()
    references = list_references(project_id)
    known: dict[str, list[tuple[str, str]]] = {}
    for group, (table, described_in) in ENTITY_TABLES.items():
        found: dict[str, tuple[str, str]] = {}
        rows = client.table(table).select(f"name, {described_in}").eq("project_id", project_id).execute().data
        for entity in as_records(rows):
            name = clean_text(entity.get("name"))
            if name:
                found.setdefault(name_key(name), (name, clean_text(entity.get(described_in))))
        for reference in references:
            if reference["kind"] == REFERENCE_KINDS[group]:
                found.setdefault(name_key(reference["name"]), (reference["name"], "the user has a picture of it"))
        known[group] = list(found.values())
    return known


def start_planning(project_id: str, pacing: str = DEFAULT_PACING, note: str = "") -> dict[str, Any]:
    """Plan every shot of the confirmed song in the background, replacing an earlier plan."""
    if pacing not in PACING_SECONDS:
        raise ValueError(f"Pacing must be one of {', '.join(PACING_SECONDS)}")
    song = song_row(project_id)
    if song["status"] == "running" and is_live(song["run_id"]):
        raise SongBusyError("Wait for the song's analysis to finish before planning the shots.")
    if not song["confirmed_at"] or not song["sections"]:
        raise ValueError("Confirm the song map on the Song page first: the shots are cut to its sections and beat.")
    current = plan_row(project_id)
    if current and current["status"] == "running" and is_live(current["plan_id"]):
        raise SongBusyError("The shots are already being planned.")

    plan_id = str(uuid.uuid4())
    values = {
        "plan_id": plan_id, "status": "running", "error_message": None,
        "pacing": pacing, "note": note.strip()[:MAX_NOTE_CHARS],
    }
    table = require_supabase_client().table(PLANS)
    if current:
        # The old plan_id in the filter lets only one of two simultaneous requests through.
        query = table.update(values).eq("project_id", project_id).eq("plan_id", current["plan_id"])
    else:
        query = table.insert({"project_id": project_id, **values})
    rows = as_records(query.execute().data)
    if not rows:
        raise SongBusyError("The shots are already being planned.")
    start_run(plan_id, lambda: _run(rows[0], song))
    return plan_view(rows[0], song)


def _save(project_id: str, plan_id: str, changes: Mapping[str, Any]) -> dict[str, Any] | None:
    rows = as_records(
        require_supabase_client().table(PLANS).update(dict(changes))
        .eq("project_id", project_id).eq("plan_id", plan_id).execute().data
    )
    return rows[0] if rows else None


def _run(row: Mapping[str, Any], song: Mapping[str, Any]) -> None:
    project_id, plan_id = row["project_id"], row["plan_id"]
    changes: dict[str, Any]
    try:
        plan = plan_shots(song, cut_song(song, row["pacing"]), known_entities(project_id), row["note"])
        changes = {**plan, "status": "ready", "based_on": song_fingerprint(song), "is_changed": True}
    except Exception as error:  # noqa: BLE001 - every failure is shown on the plan
        logger.warning("Planning the shots failed for project %s", project_id, exc_info=True)
        changes = {"status": "failed", "error_message": f"The shots couldn't be planned: {describe_error(error)}"}
    try:
        if _save(project_id, plan_id, changes) is None:
            logger.info("Shot plan %s was replaced by a newer one", plan_id)
    except Exception:  # noqa: BLE001 - the database may be what failed; the plan then shows as stopped
        logger.exception("Could not save shot plan %s", plan_id)


def editable_plan(project_id: str, plan_id: str) -> dict[str, Any]:
    """The plan the user is looking at, when it can be changed now."""
    row = plan_row(project_id)
    if row is None:
        raise LookupError("This project has no shot plan yet.")
    if row["status"] == "running" and is_live(row["plan_id"]):
        raise SongBusyError("Wait until the shots are planned.")
    if row["plan_id"] != plan_id:
        raise SongBusyError(STALE_MESSAGE)
    return row


def plan_changes(row: Mapping[str, Any], edits: Mapping[str, Any], duration: float) -> dict[str, Any]:
    """The columns to write for a user's edits.

    Someone or something removed from the lists also leaves the shots, so shots never name
    what the plan doesn't have.
    """
    plan = {field: edits[field] if edits.get(field) is not None else row[field] for field in CONTENT}
    changes: dict[str, Any] = {
        "concept": clean_text(plan["concept"]),
        "look": clean_text(plan["look"]),
        "characters": clean_entities(plan["characters"], with_role=True),
        "places": clean_entities(plan["places"]),
        "objects": clean_entities(plan["objects"]),
    }
    changes["shots"] = [
        {"id": shot["id"], "start": shot["start"], "end": shot["end"], **clean_shot(shot, changes)}
        for shot in check_shot_times(plan["shots"], duration)
    ]
    return changes


def save_plan(project_id: str, plan_id: str, edits: Mapping[str, Any]) -> dict[str, Any]:
    row = editable_plan(project_id, plan_id)
    if not row["shots"]:
        raise ValueError("There is no plan to change yet.")
    song = song_row(project_id)
    changes = plan_changes(row, edits, song["duration"])
    if all(row[field] == value for field, value in changes.items()):
        return plan_view(row, song)
    saved = _save(project_id, plan_id, {**changes, "is_changed": True})
    if saved is None:
        raise SongBusyError(STALE_MESSAGE)
    return plan_view(saved, song)


def mark_applied(project_id: str, plan_id: str, applied_at: str) -> dict[str, Any] | None:
    return _save(project_id, plan_id, {"applied_at": applied_at, "is_changed": False})
