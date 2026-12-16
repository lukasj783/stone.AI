"""Pictures and motion clips a music video should use: artist, places, objects, look, dance."""

import logging
from io import BytesIO
from pathlib import PurePath
from typing import Any
from urllib.parse import unquote, urlparse

from PIL import Image, UnidentifiedImageError

from core.supabase_client import require_supabase_client
from core.supabase_records import as_records
from services.wavespeed_service import upload_source_image, upload_source_video

logger = logging.getLogger(__name__)

REFERENCES = "music_video_references"
IMAGE_KINDS = ("character", "location", "object", "style")
KINDS = (*IMAGE_KINDS, "motion")
IMAGE_FORMATS = {"PNG": ("png", "image/png"), "JPEG": ("jpg", "image/jpeg"), "WEBP": ("webp", "image/webp")}
VIDEO_TYPES = {"mp4": "video/mp4", "mov": "video/quicktime", "webm": "video/webm"}
MAX_IMAGE_BYTES = 20 * 1024 * 1024
# Supabase's default limit per stored file.
MAX_VIDEO_BYTES = 50 * 1024 * 1024
MAX_REFERENCES = 60
MAX_NAME_CHARS = 80
PUBLIC_PATH = "/storage/v1/object/public/"


class ReferenceNotFoundError(LookupError):
    """The reference was already removed."""


def _clean_name(name: str) -> str:
    cleaned = " ".join(name.split())[:MAX_NAME_CHARS]
    if not cleaned:
        raise ValueError("Give it a name.")
    return cleaned


def _store(kind: str, filename: str, content: bytes) -> str:
    if kind == "motion":
        extension = PurePath(filename).suffix.lstrip(".").lower()
        if extension not in VIDEO_TYPES:
            raise ValueError("Motion references must be MP4, MOV or WebM videos.")
        if len(content) > MAX_VIDEO_BYTES:
            raise ValueError(f"The video is too large: the limit is {MAX_VIDEO_BYTES // 1024 // 1024} MB.")
        return upload_source_video(content, filename, VIDEO_TYPES[extension])
    if len(content) > MAX_IMAGE_BYTES:
        raise ValueError(f"The picture is too large: the limit is {MAX_IMAGE_BYTES // 1024 // 1024} MB.")
    try:
        with Image.open(BytesIO(content)) as image:
            image_format = IMAGE_FORMATS.get(image.format or "")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        image_format = None
    if image_format is None:
        raise ValueError("Pictures must be PNG, JPG or WebP files.")
    return upload_source_image(content, f"reference.{image_format[0]}", image_format[1])


def list_references(project_id: str) -> list[dict[str, Any]]:
    response = (
        require_supabase_client().table(REFERENCES).select("*")
        .eq("project_id", project_id).order("created_at").execute()
    )
    return as_records(response.data)


def add_reference(project_id: str, *, kind: str, filename: str, content: bytes) -> dict[str, Any]:
    if kind not in KINDS:
        raise ValueError(f"Reference kind must be one of {', '.join(KINDS)}")
    if not content:
        raise ValueError("The file is empty.")
    if len(list_references(project_id)) >= MAX_REFERENCES:
        raise ValueError(f"A music video can have at most {MAX_REFERENCES} references. Remove one first.")
    name = _clean_name(PurePath(filename).stem.replace("_", " ").replace("-", " ") or kind.title())
    url = _store(kind, filename, content)
    response = require_supabase_client().table(REFERENCES).insert({
        "project_id": project_id, "kind": kind, "name": name, "url": url,
    }).execute()
    return as_records(response.data)[0]


def rename_reference(project_id: str, reference_id: str, name: str) -> dict[str, Any]:
    response = (
        require_supabase_client().table(REFERENCES).update({"name": _clean_name(name)})
        .eq("id", reference_id).eq("project_id", project_id).execute()
    )
    rows = as_records(response.data)
    if not rows:
        raise ReferenceNotFoundError("That reference was already removed.")
    return rows[0]


def remove_stored_file(url: str) -> None:
    """Delete a file in this project's storage by its public URL; a failure is only logged."""
    path = urlparse(url).path
    if PUBLIC_PATH not in path:
        return
    bucket, _, name = unquote(path.split(PUBLIC_PATH, 1)[1]).partition("/")
    try:
        require_supabase_client().storage.from_(bucket).remove([name])
    except Exception:  # noqa: BLE001 - nothing refers to the file any more
        logger.warning("Could not delete the stored file %s", name, exc_info=True)


def remove_reference(project_id: str, reference_id: str) -> None:
    """Remove a reference and its file, which may be a photo of a real person."""
    client = require_supabase_client()
    response = client.table(REFERENCES).delete().eq("id", reference_id).eq("project_id", project_id).execute()
    for row in as_records(response.data):
        remove_stored_file(str(row["url"]))
