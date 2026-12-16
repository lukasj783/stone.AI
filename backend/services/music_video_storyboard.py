"""Turn a music video's shot plan into the project's cast, scenes and shots, and draw its frames.

Applying a plan makes one scene per section of the song, with its planned shots. The existing
Storyboards, Shot List and Timeline pages then work on them like on any other project's.

Applying it again after editing keeps every frame whose shot still looks the same: only its
place in the song changes. Rows are matched by the shot's id in the plan, and ``look_key`` says
whether its picture would change. Nothing is lost without ``confirmed``.

Frames are prepared when they are drawn, not when the plan is applied, so they use the character
sheets and pictures made in between. A shot made here is never planned again by the screenplay
shot planner: its time in the song is fixed.
"""

import hashlib
import json
import logging
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any

from core.supabase_client import require_supabase_client
from core.supabase_records import as_record, as_records
from services.entity_references import upload_entity_reference
from services.music_video_plan import (
    ENTITY_TABLES,
    REFERENCE_KINDS,
    editable_plan,
    mark_applied,
    plan_row,
    plan_view,
    song_row,
)
from services.music_video_planner import name_key, sung_in
from services.music_video_references import list_references
from services.project_visual_style import apply_visual_style, load_project_visual_style
from services.script_config import load_project_script_context
from services.song_analysis import SongBusyError
from services.song_sections import section_at, section_names
from services.storyboard_batch import active_batch_id
from services.storyboard_generation import (
    PLANNER_SONG,
    PreparedSceneStoryboard,
    _build_frames_from_shot_plans,
    _gather_scene_linked_entities,
    _shot_ids_with_storyboard_image,
    _start_scene_job,
    load_environment,
)
from services.wavespeed_service import _download_file_bytes, upload_source_image

logger = logging.getLogger(__name__)

BLOCK_TYPES = {"performance": "performance", "dance": "performance", "story": "narrative_visual", "detail": "b_roll"}
LOOK_FIELDS = ("type", "description", "shot_size", "camera_angle", "characters", "place", "objects")
IMAGE_TYPES = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"}
# Ids in one filter, and rows in one answer.
IN_FILTER = 100
PAGE = 1000


def look_key(shot: Mapping[str, Any]) -> str:
    """Changes when a shot's picture would; its times and camera move don't count."""
    shown = json.dumps([shot[field] for field in LOOK_FIELDS], ensure_ascii=False)
    return hashlib.sha256(shown.encode()).hexdigest()[:16]


def song_shot(row: Mapping[str, Any]) -> dict[str, Any] | None:
    """The planned shot a ``shots`` row was made from, or None for a row of another kind."""
    metadata = as_record(row.get("metadata")) or {}
    return as_record(metadata.get("song_shot")) if metadata.get("planner") == PLANNER_SONG else None


def scenes_from_plan(plan: Mapping[str, Any], song: Mapping[str, Any]) -> list[dict[str, Any]]:
    """The plan's shots grouped by the section they start in, in song order."""
    sections = song["sections"]
    names = section_names(sections)
    scenes: list[dict[str, Any]] = []
    for shot in plan["shots"]:
        index = section_at(sections, shot["start"])
        if not scenes or scenes[-1]["section_id"] != sections[index]["id"]:
            scenes.append({"section_id": sections[index]["id"], "title": names[index], "shots": []})
        scenes[-1]["shots"].append(shot)
    for scene in scenes:
        places = [shot["place"] for shot in scene["shots"] if shot["place"]]
        scene["location"] = max(dict.fromkeys(places), key=places.count) if places else None
        scene["start"], scene["end"] = scene["shots"][0]["start"], scene["shots"][-1]["end"]
        scene["summary"] = scene["shots"][0]["description"]
    return scenes


# ── The cast, places and objects ─────────────────────────────────────────────

def _add_picture(project_id: str, group: str, entity: dict[str, Any], url: str) -> None:
    """Make a Song page reference the entity's main picture, as a copy: the reference can be removed."""
    content = _download_file_bytes(url)
    content_type = IMAGE_TYPES.get(url.split("?")[0].rsplit(".", 1)[-1].lower(), "image/png")
    if group != "characters":
        entity_type = "environment" if group == "places" else "prop"
        upload_entity_reference(entity_type, project_id, entity["id"], content, content_type, None)
        return
    client = require_supabase_client()
    stored = upload_source_image(content, f"character.{content_type.split('/')[1]}", content_type)
    assets = as_records(client.table("assets").insert({
        "project_id": project_id, "type": "image", "source": "upload", "name": entity["name"], "url": stored,
        "mime_type": content_type, "size_bytes": len(content), "metadata": {"character_id": entity["id"]},
    }).execute().data)
    client.table("characters").update({"primary_asset_id": assets[0]["id"]}).eq("id", entity["id"]).execute()


def ensure_entities(project_id: str, plan: Mapping[str, Any]) -> list[str]:
    """Add the plan's people, places and objects that the project doesn't have yet.

    Ones it has are the user's own: only an empty description or a missing picture is filled
    in. Returns the names whose picture couldn't be copied.
    """
    client = require_supabase_client()
    pictures = {
        (reference["kind"], name_key(reference["name"])): reference["url"] for reference in list_references(project_id)
    }
    without_picture: list[str] = []
    for group, (table, described_in) in ENTITY_TABLES.items():
        rows = client.table(table).select(f"id, name, {described_in}, primary_asset_id").eq("project_id", project_id).execute().data
        existing = {name_key(str(entity["name"])): entity for entity in as_records(rows)}
        for planned in plan[group]:
            entity = existing.get(name_key(planned["name"]))
            if entity is None:
                values = {
                    "project_id": project_id, "name": planned["name"], described_in: planned["description"] or None,
                    "metadata": {"source": "music_video"},
                }
                if group == "characters":
                    values["character_type"] = planned["role"]
                entity = as_records(client.table(table).insert(values).execute().data)[0]
            elif planned["description"] and not str(entity.get(described_in) or "").strip():
                client.table(table).update({described_in: planned["description"]}).eq("id", entity["id"]).execute()
            picture = pictures.get((REFERENCE_KINDS[group], name_key(planned["name"])))
            if picture and not entity.get("primary_asset_id"):
                try:
                    _add_picture(project_id, group, entity, picture)
                except Exception:  # noqa: BLE001 - the plan is still usable; the user can add the picture
                    logger.warning("Could not copy the picture of %s", planned["name"], exc_info=True)
                    without_picture.append(planned["name"])
    return without_picture


# ── Scenes and shots ─────────────────────────────────────────────────────────

def _project_rows(table: str, columns: str, project_id: str) -> list[dict[str, Any]]:
    """Every row of the project; one answer holds at most a thousand."""
    client = require_supabase_client()
    rows: list[dict[str, Any]] = []
    while True:
        page = as_records(
            client.table(table).select(columns).eq("project_id", project_id)
            .order("id").range(len(rows), len(rows) + PAGE - 1).execute().data
        )
        rows.extend(page)
        if len(page) < PAGE:
            return rows


def _delete_rows(table: str, ids: Sequence[str]) -> None:
    for first in range(0, len(ids), IN_FILTER):
        require_supabase_client().table(table).delete().in_("id", list(ids[first:first + IN_FILTER])).execute()


def _check_nothing_running(project_id: str) -> None:
    videos = require_supabase_client().table("video_generation_batches").select("id").eq(
        "project_id", project_id
    ).in_("status", ["queued", "running"]).execute().data
    if active_batch_id(project_id) or as_records(videos):
        raise SongBusyError("Frames or videos of this project are being made. Wait for them to finish or stop them first.")


def _shot_values(shot: Mapping[str, Any], scene_id: str, number: int) -> dict[str, Any]:
    return {
        "scene_id": scene_id,
        "shot_number": number,
        "sort_order": number - 1,
        "description": shot["description"],
        "camera_angle": f"{shot['shot_size']}, {shot['camera_angle']}",
        "camera_motion": shot["camera_motion"],
        "duration_seconds": round(shot["end"] - shot["start"], 3),
    }


def _save_scenes(project_id: str, scenes: list[dict[str, Any]], own: Mapping[str, str]) -> None:
    """Update or add a scene per section, and note its id on it."""
    client = require_supabase_client()
    unit_type = load_project_script_context(project_id).type_config.leaf_unit.key
    for order, scene in enumerate(scenes):
        values = {
            "scene_number": order + 1, "sort_order": order, "title": scene["title"],
            "slugline_raw": " - ".join(part for part in (scene["title"], scene["location"]) if part).upper(),
            "location": scene["location"], "summary": scene["summary"],
            "duration_seconds": round(scene["end"] - scene["start"], 3), "status": "complete",
            "metadata": {
                "source": "song_plan", "section_id": scene["section_id"], "start": scene["start"], "end": scene["end"],
            },
        }
        scene["id"] = own.get(scene["section_id"])
        if scene["id"]:
            client.table("scenes").update(values).eq("id", scene["id"]).execute()
            continue
        created = client.table("scenes").insert({"project_id": project_id, "unit_type": unit_type, **values}).execute().data
        scene["id"] = as_records(created)[0]["id"]


def _save_shots(
    project_id: str, scenes: Sequence[Mapping[str, Any]], rows: Mapping[str, dict[str, Any]], redrawn: set[str],
) -> None:
    """Add the plan's new shots and update the ones whose row (by plan id) is no longer right."""
    client = require_supabase_client()
    new: list[dict[str, Any]] = []
    for scene in scenes:
        for number, shot in enumerate(scene["shots"], start=1):
            values = _shot_values(shot, scene["id"], number)
            planned = {**shot, "look_key": look_key(shot)}
            row = rows.get(shot["id"])
            if row is None:
                new.append({
                    "project_id": project_id, **values, "prompt": shot["description"], "status": "pending",
                    "metadata": {"planner": PLANNER_SONG, "song_shot": planned},
                })
                continue
            values["metadata"] = {**row["metadata"], "song_shot": planned}
            if row["metadata"]["song_shot"]["type"] != shot["type"]:
                # How its video is made was chosen for another type of shot.
                values["metadata"].pop("render", None)
            if row["id"] in redrawn:
                values.update(prompt=shot["description"], status="pending")
            if any(row.get(column) != value for column, value in values.items()):
                client.table("shots").update(values).eq("id", row["id"]).execute()
    if new and len(as_records(client.table("shots").insert(new).execute().data)) != len(new):
        raise RuntimeError("Could not save the plan's shots")


def _write_script(project_id: str, scenes: Sequence[Mapping[str, Any]], song: Mapping[str, Any]) -> None:
    """The plan as script blocks: what is sung and what is seen, for the Script page and the cast's ranking."""
    client = require_supabase_client()
    client.table("script_blocks").delete().eq("project_id", project_id).execute()
    blocks: list[dict[str, Any]] = []
    heard: list[str] = []
    for scene in scenes:
        texts: list[tuple[str, str]] = []
        for shot in scene["shots"]:
            lines = sung_in(shot, song["lyric_lines"])
            # A line that carries on over a cut is written once.
            texts.extend(("lyric", line) for index, line in enumerate(lines) if index or not heard or line != heard[-1])
            heard = lines
            texts.append((BLOCK_TYPES[shot["type"]], shot["description"]))
        blocks.extend(
            {"project_id": project_id, "scene_id": scene["id"], "sort_order": order, "block_type": kind, "content": text}
            for order, (kind, text) in enumerate(texts)
        )
    client.table("script_blocks").insert(blocks).execute()


def apply_plan(project_id: str, plan_id: str, *, confirmed: bool) -> dict[str, Any]:
    """Make the project's scenes and shots match the plan.

    Without ``confirmed``, nothing changes when that would remove scenes of another kind (a
    script's) or finished frames; ``applied`` is then False and the counts say what is at stake.
    """
    plan = editable_plan(project_id, plan_id)
    if not plan["shots"]:
        raise ValueError("Plan the shots first.")
    empty = [str(number) for number, shot in enumerate(plan["shots"], start=1) if not shot["description"]]
    if empty:
        raise ValueError(f"Describe what these shots show first: {', '.join(empty)}.")
    _check_nothing_running(project_id)
    song = song_row(project_id)
    scenes = scenes_from_plan(plan, song)

    scene_rows = _project_rows("scenes", "id, metadata", project_id)
    own_scenes: dict[str, str] = {}
    for row in scene_rows:
        metadata = as_record(row.get("metadata")) or {}
        if metadata.get("source") == "song_plan":
            own_scenes.setdefault(str(metadata.get("section_id")), row["id"])
    other_scenes = {row["id"] for row in scene_rows} - set(own_scenes.values())

    shot_rows = _project_rows(
        "shots", "id, scene_id, metadata, status, shot_number, sort_order, description, camera_angle, camera_motion, duration_seconds",
        project_id,
    )
    looks = {shot["id"]: look_key(shot) for shot in plan["shots"]}
    kept: dict[str, dict[str, Any]] = {}
    for row in shot_rows:
        planned = song_shot(row)
        if planned and planned["id"] in looks:
            kept.setdefault(planned["id"], row)
    kept_ids = {row["id"] for row in kept.values()}
    stale = [row["id"] for row in shot_rows if row["id"] not in kept_ids]
    redrawn = {row["id"] for shot_id, row in kept.items() if row["metadata"]["song_shot"].get("look_key") != looks[shot_id]}

    links = [
        link for link in _project_rows("asset_links", "id, target_id, target_type, role", project_id)
        if link["target_type"] == "shot" and link["target_id"] in redrawn.union(stale)
    ]
    result = {
        "scenes": len(scenes), "shots": len(plan["shots"]), "scenes_removed": len(other_scenes),
        "frames_removed": len({link["target_id"] for link in links if link["role"] == "storyboard"}),
        "pictures_missing": [],
    }
    if not confirmed and (result["scenes_removed"] or result["frames_removed"]):
        return {**result, "applied": False, "plan": plan_view(plan, song)}

    result["pictures_missing"] = ensure_entities(project_id, plan)
    # Removals come last: deleting a scene deletes its shots, and some may have moved out of it.
    _save_scenes(project_id, scenes, own_scenes)
    # Unlinked only; the files stay in the asset library.
    _delete_rows("asset_links", [link["id"] for link in links])
    _save_shots(project_id, scenes, kept, redrawn)
    _delete_rows("shots", stale)
    current = {scene["id"] for scene in scenes}
    _delete_rows("scenes", [row["id"] for row in scene_rows if row["id"] not in current])
    _write_script(project_id, scenes, song)

    applied = mark_applied(project_id, plan_id, datetime.now(UTC).isoformat())
    return {**result, "applied": True, "plan": plan_view(applied or plan, song)}


# ── Drawing the frames ───────────────────────────────────────────────────────

def frame_for(
    planned: Mapping[str, Any],
    look: str,
    characters: list[dict[str, Any]],
    environment: dict[str, Any] | None,
    objects: list[dict[str, Any]],
) -> dict[str, Any]:
    """The prompt and reference images of one planned shot."""
    description = planned["description"]
    beat_line = f"SHOT: {description}"
    if planned["type"] == "performance":
        beat_line += " The artist is singing, mouth open mid-word."
    if look:
        beat_line += f"\nLOOK OF THE WHOLE VIDEO: {look}"
    return _build_frames_from_shot_plans([{
        "beats": [{
            "block": {"block_type": BLOCK_TYPES[planned["type"]], "content": description}, "text": description,
        }],
        "description": description,
        "camera_angle": f"{planned['shot_size']}, {planned['camera_angle']}",
        "shot_size": planned["shot_size"],
        "beat_line": beat_line,
        "speaker": None,
        "character_labels": planned["characters"],
        "character_facing": {},
        "prop_labels": planned["objects"],
        "planner": PLANNER_SONG,
    }], {"location": planned["place"] or None}, characters, environment, objects)[0]


def prepare_song_storyboard(
    project_id: str,
    scene: Mapping[str, Any],
    shots: list[dict[str, Any]],
    *,
    redo_all: bool,
    provider: str,
    model: str,
    job_id: str | None,
    storyboard_batch_id: str | None,
) -> PreparedSceneStoryboard:
    """Get a song scene's frames ready to draw: the ones without an image, or all with ``redo_all``."""
    client = require_supabase_client()
    scene_id = str(scene["id"])
    imaged = set() if redo_all else _shot_ids_with_storyboard_image(project_id, [str(shot["id"]) for shot in shots])
    pending = [shot for shot in shots if str(shot["id"]) not in imaged]
    if pending:
        plan = plan_row(project_id)
        style = load_project_visual_style(project_id, client)
        characters, _, objects = _gather_scene_linked_entities(project_id, scene_id, [])
        environments: dict[str, dict[str, Any] | None] = {}
        for shot in pending:
            planned = song_shot(shot) or {}
            place = planned["place"]
            if place not in environments:
                # Only the shot's own place: another one's pictures would draw the wrong location.
                environments[place] = load_environment(project_id, place, borrow=False) if place else None
            frame = frame_for(planned, plan["look"] if plan else "", characters, environments[place], objects)
            shot.update(prompt=frame["prompt"], status="in_progress", metadata={
                **shot["metadata"],
                "character_ids": frame["character_ids"], "characters": frame["characters"],
                "image_references": frame["image_references"],
                "styled_prompt": apply_visual_style(frame["prompt"], style),
            })
            client.table("shots").update(
                {"prompt": shot["prompt"], "status": "in_progress", "metadata": shot["metadata"]}
            ).eq("id", shot["id"]).execute()
        if redo_all:
            client.table("asset_links").delete().eq("project_id", project_id).eq("target_type", "shot").eq(
                "role", "storyboard"
            ).in_("target_id", [shot["id"] for shot in pending]).execute()
    started = _start_scene_job(
        project_id, scene_id, model, str(scene.get("slugline_raw") or scene.get("title") or ""),
        {
            "provider": provider, "phase": "rendering", "frame_count": len(shots), "shot_planner": PLANNER_SONG,
            "pending_shot_ids": [shot["id"] for shot in pending],
        },
        job_id=job_id, storyboard_batch_id=storyboard_batch_id,
    )
    return PreparedSceneStoryboard(started, PLANNER_SONG, shots, pending, reused_plan=True)
