"""Lip-sync one shot's video to one voiced script line.

Shots record the script lines they cover (metadata.source_block_ids) and the
characters in them (metadata.character_ids); voice lines record their script
line (script_block_id). The picker lists the scene's voiced lines with the line
spoken in the shot first, and the user confirms which one to sync.

The synced clip is saved as a new video asset linked to the shot, so it becomes
the shot's video (the newest link wins) and the original clip stays linked
underneath. Syncing again always starts from the original clip, never from an
already synced one.
"""

from typing import Any, Callable

from core.supabase_records import as_records

# Single-speaker lip sync onto an existing video clip.
LIPSYNC_MODEL = "wavespeed-ai/infinitetalk-fast/video-to-video"

MATCH_ORDER = {"spoken_in_shot": 0, "character_in_shot": 1, "scene": 2}


class ShotLipsyncError(ValueError):
    """The shot or the line cannot be lip-synced (bad ids, no video, no audio)."""


def _metadata(row: dict[str, Any]) -> dict[str, Any]:
    return row.get("metadata") if isinstance(row.get("metadata"), dict) else {}


def _string_set(value: Any) -> set[str]:
    return {item for item in value if isinstance(item, str)} if isinstance(value, list) else set()


def _load_shot(supabase: Any, project_id: str, shot_id: str) -> dict[str, Any]:
    rows = as_records(supabase.table("shots").select("id, scene_id, metadata").eq(
        "project_id", project_id
    ).eq("id", shot_id).execute().data)
    if not rows:
        raise ShotLipsyncError("Shot not found in this project")
    return rows[0]


def _assets_by_id(supabase: Any, asset_ids: list[str]) -> dict[str, dict[str, Any]]:
    if not asset_ids:
        return {}
    rows = as_records(supabase.table("assets").select("id, url, duration_seconds, metadata").in_(
        "id", asset_ids
    ).execute().data)
    return {str(row["id"]): row for row in rows}


def _match(line: dict[str, Any], source_block_ids: set[str], character_ids: set[str]) -> str:
    if line.get("script_block_id") in source_block_ids:
        return "spoken_in_shot"
    if line.get("character_id") in character_ids:
        return "character_in_shot"
    return "scene"


def load_shot_voice_lines(supabase: Any, project_id: str, shot_id: str) -> list[dict[str, Any]]:
    """The shot's scene's voiced lines, best match for the shot first."""
    shot = _load_shot(supabase, project_id, shot_id)
    metadata = _metadata(shot)
    source_block_ids = _string_set(metadata.get("source_block_ids"))
    character_ids = _string_set(metadata.get("character_ids"))
    lines = [
        line for line in as_records(supabase.table("voice_lines").select(
            "id, script_block_id, character_id, text, audio_asset_id, status, sort_order, metadata"
        ).eq("project_id", project_id).eq("scene_id", shot.get("scene_id")).execute().data)
        if line.get("status") == "complete" and isinstance(line.get("audio_asset_id"), str)
    ]
    audio = _assets_by_id(supabase, [line["audio_asset_id"] for line in lines])
    result = []
    for line in lines:
        asset = audio.get(line["audio_asset_id"])
        if not asset or not isinstance(asset.get("url"), str):
            continue
        duration = asset.get("duration_seconds")
        result.append({
            "voice_line_id": str(line["id"]),
            "speaker": _metadata(line).get("speaker"),
            "text": line.get("text") or "",
            "audio_url": asset["url"],
            "duration_seconds": float(duration) if duration is not None else None,
            "match": _match(line, source_block_ids, character_ids),
            "sort_order": int(line.get("sort_order") or 0),
        })
    return sorted(result, key=lambda line: (MATCH_ORDER[line["match"]], line["sort_order"]))


def _original_video(supabase: Any, project_id: str, shot_id: str) -> dict[str, Any]:
    """The shot's current video, or the clip it was synced from if it is a lip-synced one."""
    links = as_records(supabase.table("asset_links").select("asset_id, created_at").eq(
        "project_id", project_id
    ).eq("target_type", "shot").eq("target_id", shot_id).eq("role", "video").execute().data)
    if not links:
        raise ShotLipsyncError("This shot has no video yet; render its clip before lip-syncing")
    newest = max(links, key=lambda link: str(link.get("created_at") or ""))
    current = _assets_by_id(supabase, [newest["asset_id"]]).get(newest["asset_id"])
    if not current:
        raise ShotLipsyncError("This shot's video file is missing")
    source_id = _metadata(current).get("source_video_asset_id")
    if isinstance(source_id, str):
        current = _assets_by_id(supabase, [source_id]).get(source_id) or current
    if not isinstance(current.get("url"), str):
        raise ShotLipsyncError("This shot's video file is missing")
    return current


def lipsync_shot(
    supabase: Any,
    project_id: str,
    shot_id: str,
    voice_line_id: str,
    run_lipsync: Callable[[str, str], str],
) -> dict[str, Any]:
    """Sync the line onto the shot's original clip and make the result the shot's video.

    ``run_lipsync(video_url, audio_url)`` returns the stored URL of the synced clip.
    """
    shot = _load_shot(supabase, project_id, shot_id)
    line = next(
        (candidate for candidate in load_shot_voice_lines(supabase, project_id, shot_id)
         if candidate["voice_line_id"] == voice_line_id),
        None,
    )
    if line is None:
        raise ShotLipsyncError("Pick a voiced line from this shot's scene")
    video = _original_video(supabase, project_id, shot_id)

    url = run_lipsync(video["url"], line["audio_url"])

    inserted = as_records(supabase.table("assets").insert({
        "project_id": project_id,
        "type": "video",
        "source": "generation",
        "name": f"Lip sync - {line.get('speaker') or 'line'} - shot {shot_id}",
        "url": url,
        "mime_type": "video/mp4",
        "duration_seconds": line.get("duration_seconds"),
        "metadata": {
            "lipsync": True,
            "model": LIPSYNC_MODEL,
            "source_video_asset_id": str(video["id"]),
            "voice_line_id": voice_line_id,
            "scene_id": shot.get("scene_id"),
        },
    }).execute().data)
    if not inserted:
        raise RuntimeError("Saving the lip-synced clip returned no row")
    asset_id = str(inserted[0]["id"])
    supabase.table("asset_links").insert({
        "project_id": project_id,
        "asset_id": asset_id,
        "target_type": "shot",
        "target_id": shot_id,
        "role": "video",
        "metadata": {"lipsync": True, "voice_line_id": voice_line_id},
    }).execute()
    return {"shot_id": shot_id, "video_asset_id": asset_id, "video_url": url}
