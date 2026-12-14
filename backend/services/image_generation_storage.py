import httpx
import uuid
from typing import Any

from core.supabase_client import get_supabase_client
from schemas.image_generation import CreateImageRequest, CreateImageResponse


OUTPUT_IMAGES_BUCKET = "output-images"
_SAVED_IMAGE_PATH = f"/storage/v1/object/public/{OUTPUT_IMAGES_BUCKET}/"
_IMAGE_EXTENSIONS = ("png", "jpg", "jpeg", "webp")


def extract_storage_filename(url: str | None) -> str:
    if not url or not isinstance(url, str):
        return ""

    return url.split("/")[-1].split("?")[0]


def image_extension(url: str) -> str:
    """The URL's image file extension, or png when it names none we store."""
    extension = url.split("?")[0].split(".")[-1].lower()
    return extension if extension in _IMAGE_EXTENSIONS else "png"


def saved_image_filename(source_url: str) -> str:
    """
    The name the saved copy of a provider image gets. It is derived from the provider URL, which
    is what the page holds, so the page can later find and delete the copy by that URL.
    """
    return f"{uuid.uuid5(uuid.NAMESPACE_URL, source_url)}.{image_extension(source_url)}"


def is_saved_image_url(url: str) -> bool:
    return _SAVED_IMAGE_PATH in url


def array_contains_filter(value: str) -> str:
    """A PostgREST `cs` value matching text arrays that hold `value`, quoted for commas and quotes."""
    escaped = value.replace("\\", "\\\\").replace('"', '\\"')
    return '{"' + escaped + '"}'


def log_generation_to_supabase(payload: CreateImageRequest, response: CreateImageResponse) -> None:
    supabase = get_supabase_client()
    if not supabase:
        return

    try:
        permanent_images = []
        for image_url in response.images:
            if image_url and image_url.startswith("http"):
                try:
                    download = httpx.get(image_url, timeout=30.0)
                    download.raise_for_status()
                    file_ext = image_extension(image_url)
                    filename = saved_image_filename(image_url)
                    content_type = f"image/{'jpeg' if file_ext == 'jpg' else file_ext}"
                    supabase.storage.from_(OUTPUT_IMAGES_BUCKET).upload(
                        file=download.content,
                        path=filename,
                        file_options={"content-type": content_type},
                    )
                    permanent_images.append(
                        supabase.storage.from_(OUTPUT_IMAGES_BUCKET).get_public_url(filename)
                    )
                except Exception as upload_error:
                    print(f"Failed to upload image {image_url}: {upload_error}")
                    permanent_images.append(image_url)
            else:
                permanent_images.append(image_url)

        response.images = permanent_images
        model_value = payload.model.value if hasattr(payload.model, "value") else payload.model
        supabase.table("image_generations").insert({
            "model": model_value,
            "prompt": payload.prompt,
            "aspect_ratio": payload.aspect_ratio,
            "num_images": payload.num_images,
            "resolution": payload.resolution,
            "image_mapping": payload.image_mapping,
            "result_images": permanent_images,
        }).execute()
    except Exception as error:
        print(f"Failed to log generation to Supabase: {error}")


def delete_image_result(supabase: Any, url: str) -> int:
    """
    Deletes an image a tool made, given the URL the page shows: the provider's URL for an image
    made this visit, or the saved copy's. Removes the saved copy from storage and from its
    image_generations row, and the row once it holds no images. Returns how many rows changed.
    """
    candidates = [url]
    if not is_saved_image_url(url):
        candidates.append(
            supabase.storage.from_(OUTPUT_IMAGES_BUCKET).get_public_url(saved_image_filename(url))
        )

    stored = [extract_storage_filename(candidate) for candidate in candidates if is_saved_image_url(candidate)]
    if stored:
        try:
            supabase.storage.from_(OUTPUT_IMAGES_BUCKET).remove(stored)
        except Exception as error:
            print(f"Failed to delete {stored} from storage: {error}")

    changed = 0
    for candidate in candidates:
        rows = (
            supabase.table("image_generations")
            .select("id, result_images")
            .filter("result_images", "cs", array_contains_filter(candidate))
            .execute()
        ).data or []
        for row in rows:
            images = row.get("result_images") or []
            remaining = [image for image in images if image != candidate]
            if remaining:
                supabase.table("image_generations").update({"result_images": remaining}).eq("id", row["id"]).execute()
            else:
                supabase.table("image_generations").delete().eq("id", row["id"]).execute()
            changed += 1
    return changed
