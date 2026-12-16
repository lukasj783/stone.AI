import json
import re
import uuid
from dataclasses import dataclass
import os
import requests
import wavespeed
from core.provider_errors import ProviderServiceError
from core.supabase_client import get_supabase_client
from schemas.image_generation import CreateImageRequest, CreateImageResponse
from schemas.video_generation import CreateImageToVideoRequest, CreateVideoRequest, CreateMotionTransferRequest, CreateLipsyncRequest
from services.storyboard_models import GPT_IMAGE_EDIT_MODEL, LEGACY_GPT_IMAGE_EDIT_MODELS, STORYBOARD_MODELS

class WaveSpeedServiceError(ProviderServiceError):
    """A WaveSpeed call failed. ``status``, ``code`` and ``provider_message`` hold what WaveSpeed answered."""

    provider = "WaveSpeed"


# wavespeed-python only raises plain RuntimeErrors, so what WaveSpeed answered is read back from their text.
SDK_HTTP_ERROR = re.compile(r"HTTP (\d{3}): (.*)", re.DOTALL)
SDK_PREDICTION_FAILED = re.compile(r"Prediction failed \(task_id: [^)]*\): (.*)", re.DOTALL)


def _parse_wavespeed_body(body: str) -> tuple[int | None, str | None]:
    """WaveSpeed's application ``code`` and message from a JSON error body (https://wavespeed.ai/docs/error-codes)."""
    try:
        data = json.loads(body)
    except (TypeError, ValueError):
        return None, body.strip() or None
    if not isinstance(data, dict):
        return None, body.strip() or None
    code = data.get("code")
    message = data.get("message") or data.get("error")
    return (code if isinstance(code, int) else None), (str(message) if message else None)


def _wavespeed_reply_error(action: str, status: int | None, body: str) -> WaveSpeedServiceError:
    code, message = _parse_wavespeed_body(body)
    reason = f"WaveSpeed rejected the request: {message}" if message else f"WaveSpeed answered with HTTP {status}"
    return WaveSpeedServiceError(f"{action}: {reason}", status=status, code=code, provider_message=message)


def wavespeed_error_from(action: str, error: Exception) -> WaveSpeedServiceError:
    """A WaveSpeedServiceError for a failed SDK or HTTP call, keeping what WaveSpeed said without raw HTTP text.

    Raise it ``from error`` so timeouts and network failures underneath can still be recognised.
    """
    if isinstance(error, WaveSpeedServiceError):
        return error
    if isinstance(error, requests.HTTPError) and error.response is not None:
        return _wavespeed_reply_error(action, error.response.status_code, error.response.text)
    text = str(error)
    http = SDK_HTTP_ERROR.search(text)
    if http:
        return _wavespeed_reply_error(action, int(http.group(1)), http.group(2))
    failed = SDK_PREDICTION_FAILED.search(text)
    if failed:
        reason = failed.group(1).strip()
        return WaveSpeedServiceError(f"{action}: WaveSpeed could not finish the job: {reason}", provider_message=reason)
    return WaveSpeedServiceError(f"{action}: {text}")


MULTI_IMAGE_ASPECT_RATIOS = {"3:2", "2:3", "3:4", "4:3"}
NANO_BANANA_ASPECT_RATIOS = {
    "1:1", "3:2", "2:3", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"
}
NANO_BANANA_2_ASPECT_RATIOS = NANO_BANANA_ASPECT_RATIOS | {"1:4", "4:1", "1:8", "8:1"}
NANO_BANANA_RESOLUTIONS = {"1k", "2k", "4k"}
NANO_BANANA_2_RESOLUTIONS = {"0.5k", "1k", "2k", "4k"}
OUTPUT_FORMATS = {"png", "jpeg"}
INPAINT_MODELS = {"wavespeed-ai/flux-fill-dev", "google/nano-banana-pro/edit"}


DEFAULT_IMAGE_TIMEOUT_SECONDS = 600.0


def _image_timeout_seconds() -> float:
    """How long to wait for one image. Without a limit the SDK polls forever (and allows 10 hours
    per HTTP read), so a request lost in an internet drop would never fail and be retried."""
    try:
        return max(30.0, float(os.environ.get("WAVESPEED_IMAGE_TIMEOUT_SECONDS", DEFAULT_IMAGE_TIMEOUT_SECONDS)))
    except ValueError:
        return DEFAULT_IMAGE_TIMEOUT_SECONDS


def _create_wavespeed_client() -> wavespeed.Client:
    api_key = os.environ.get("WAVESPEED_API_KEY")
    if api_key:
        return wavespeed.Client(api_key=api_key)
    return wavespeed.Client()


def _normalize_output_format(output_format: str | None) -> str:
    normalized = (output_format or "png").strip().lower()
    if normalized == "jpg":
        normalized = "jpeg"
    return normalized if normalized in OUTPUT_FORMATS else "png"


def _normalize_resolution(resolution: str | None, allowed: set[str], fallback: str = "1k") -> str:
    normalized = (resolution or fallback).strip().lower()
    return normalized if normalized in allowed else fallback


def _normalize_aspect_ratio(aspect_ratio: str | None, allowed: set[str], fallback: str = "4:3") -> str:
    normalized = (aspect_ratio or fallback).strip()
    return normalized if normalized in allowed else fallback


def _size_from_aspect_ratio(aspect_ratio: str | None) -> str:
    mapping = {
        "1:1": "1024*1024",
        "3:2": "1216*832",
        "2:3": "832*1216",
        "3:4": "864*1152",
        "4:3": "1152*864",
        "4:5": "896*1120",
        "5:4": "1120*896",
        "9:16": "768*1344",
        "16:9": "1344*768",
        "21:9": "1536*640",
    }
    return mapping.get((aspect_ratio or "").strip(), "1024*1024")


def _size_from_dimensions(width: int | None, height: int | None, aspect_ratio: str | None) -> str:
    if not width or not height or width <= 0 or height <= 0:
        return _size_from_aspect_ratio(aspect_ratio)

    output_width = float(width)
    output_height = float(height)
    max_dimension = max(output_width, output_height)
    min_dimension = min(output_width, output_height)

    if max_dimension > 1536:
        scale = 1536 / max_dimension
        output_width *= scale
        output_height *= scale
    elif min_dimension < 256:
        scale = 256 / min_dimension
        output_width *= scale
        output_height *= scale

    return f"{round(output_width)}*{round(output_height)}"


def _normalize_num_images(num_images: int | None, maximum: int = 4) -> int:
    if num_images is None:
        return 1
    return min(maximum, max(1, num_images))


def _extract_input_images(payload: CreateImageRequest) -> list[str]:
    if payload.image_mapping:
        raw_images = list(payload.image_mapping.values())
    else:
        raw_images = payload.image_input or []

    images = [image for image in raw_images if isinstance(image, str) and image.startswith(("http://", "https://"))]
    if raw_images and len(images) != len(raw_images):
        raise WaveSpeedServiceError(
            "WaveSpeed image edit requires publicly accessible HTTP image URLs. "
            "Local data/blob URLs must be uploaded before generation."
        )
    return images


def _extract_output_urls(output: object) -> list[str]:
    if not isinstance(output, dict):
        return []

    outputs = output.get("outputs")
    if outputs is None and isinstance(output.get("data"), dict):
        outputs = output["data"].get("outputs")

    if isinstance(outputs, list):
        return [item for item in outputs if isinstance(item, str)]
    if isinstance(outputs, str):
        return [outputs]
    return []


def generate_wavespeed_images(payload: CreateImageRequest) -> CreateImageResponse:
    try:
        client = _create_wavespeed_client()
        params: dict[str, object] = {
            "prompt": payload.prompt,
            "enable_base64_output": False,
            "enable_sync_mode": False
        }

        model_name = payload.model
        if model_name in LEGACY_GPT_IMAGE_EDIT_MODELS:
            model_name = GPT_IMAGE_EDIT_MODEL
        output_fmt = _normalize_output_format(payload.output_format)
        input_images = _extract_input_images(payload)

        is_edit_model = "edit" in model_name
        if is_edit_model and not input_images:
            raise WaveSpeedServiceError(f"{model_name} requires at least one input image URL.")

        if input_images:
            params["images"] = input_images

        storyboard_spec = STORYBOARD_MODELS.get(model_name)
        if storyboard_spec:
            # Storyboard edit models carry their own request shape (see storyboard_models.py).
            params = storyboard_spec.build_params(
                payload.prompt, input_images, payload.aspect_ratio, payload.resolution, payload.output_format,
            )
        # Text-to-image params
        elif "nano-banana-pro/text-to-image-multi" in model_name:
            params["aspect_ratio"] = _normalize_aspect_ratio(payload.aspect_ratio, MULTI_IMAGE_ASPECT_RATIOS)
            params["num_images"] = 2
            params["output_format"] = output_fmt
        elif model_name.endswith("nano-banana-pro/text-to-image"):
            params["aspect_ratio"] = _normalize_aspect_ratio(payload.aspect_ratio, NANO_BANANA_ASPECT_RATIOS, "1:1")
            params["resolution"] = _normalize_resolution(payload.resolution, NANO_BANANA_RESOLUTIONS)
            params["output_format"] = output_fmt
        elif "nano-banana-2/text-to-image" in model_name or "nano-banana-2.1/text-to-image" in model_name:
            params["aspect_ratio"] = _normalize_aspect_ratio(payload.aspect_ratio, NANO_BANANA_2_ASPECT_RATIOS, "1:1")
            params["output_format"] = output_fmt
            params["resolution"] = _normalize_resolution(payload.resolution, NANO_BANANA_2_RESOLUTIONS)
            params["enable_image_search"] = bool(payload.image_search)
            params["enable_web_search"] = bool(payload.google_search)
        elif "seedream" in model_name and "edit" not in model_name:
            params["size"] = _size_from_aspect_ratio(payload.aspect_ratio)
            
        # Image-to-image params (GPT Image edit models are in STORYBOARD_MODELS above)
        elif "edit-multi" in model_name:
            params["aspect_ratio"] = _normalize_aspect_ratio(payload.aspect_ratio, MULTI_IMAGE_ASPECT_RATIOS)
            params["num_images"] = 2
            params["output_format"] = output_fmt
        elif "nano-banana/edit" in model_name or "nano-banana-pro/edit" in model_name:
            params["aspect_ratio"] = _normalize_aspect_ratio(payload.aspect_ratio, NANO_BANANA_ASPECT_RATIOS, "1:1")
            params["output_format"] = output_fmt
            if "nano-banana-pro/edit" in model_name:
                params["resolution"] = _normalize_resolution(payload.resolution, NANO_BANANA_RESOLUTIONS)
        elif "seedream-v5.0-lite/edit-sequential" in model_name:
            params["size"] = _size_from_aspect_ratio(payload.aspect_ratio)
            params["max_images"] = payload.num_images
            params["output_format"] = output_fmt
        elif "seedream-v4.5/edit" in model_name:
            params["size"] = _size_from_aspect_ratio(payload.aspect_ratio)

        output = client.run(model_name, params, timeout=_image_timeout_seconds())
        images = _extract_output_urls(output)

        if not images:
            raise WaveSpeedServiceError(f"No images were returned by WaveSpeed. Last output: {output!r}")

        return CreateImageResponse(
            model=model_name,
            images=images
        )
    except Exception as e:
        raise wavespeed_error_from("WaveSpeed image generation failed", e) from e


def upload_inpaint_image(file_bytes: bytes, filename: str, content_type: str, role: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "png"
    safe_ext = ext if ext in {"png", "jpg", "jpeg", "webp"} else "png"
    safe_role = "mask" if role == "mask" else "base"
    storage_name = f"inpaint_{safe_role}_{uuid.uuid4().hex}.{safe_ext}"
    normalized_content_type = content_type or f"image/{'jpeg' if safe_ext == 'jpg' else safe_ext}"
    return _upload_bytes_to_bucket("output-images", file_bytes, storage_name, normalized_content_type)


def generate_wavespeed_inpaint(
    model: str,
    prompt: str,
    base_image_url: str,
    mask_image_url: str,
    aspect_ratio: str = "1:1",
    resolution: str | None = "1k",
    output_format: str = "png",
    num_images: int = 1,
    source_width: int | None = None,
    source_height: int | None = None,
) -> CreateImageResponse:
    if model not in INPAINT_MODELS:
        raise WaveSpeedServiceError(f"Unsupported inpaint model: {model}")

    try:
        client = _create_wavespeed_client()
        output_fmt = _normalize_output_format(output_format)

        if model == "wavespeed-ai/flux-fill-dev":
            params: dict[str, object] = {
                "image": base_image_url,
                "mask_image": mask_image_url,
                "prompt": prompt,
                "size": _size_from_dimensions(source_width, source_height, aspect_ratio),
                "num_images": _normalize_num_images(num_images),
                "num_inference_steps": 28,
                "guidance_scale": 30,
                "seed": 0,
                "loras": [],
            }
        else:
            guided_prompt = (
                "Use the first image as the source image. Use the second image as a black-and-white mask: "
                "white pixels mark the only area to edit, and black pixels must be preserved exactly. "
                "Do not change unmasked areas. Edit the masked area with this instruction: "
                f"{prompt}"
            )
            params = {
                "prompt": guided_prompt,
                "images": [base_image_url, mask_image_url],
                "aspect_ratio": _normalize_aspect_ratio(aspect_ratio, NANO_BANANA_ASPECT_RATIOS, "1:1"),
                "resolution": _normalize_resolution(resolution, NANO_BANANA_RESOLUTIONS),
                "output_format": output_fmt,
                "enable_sync_mode": False,
                "enable_base64_output": False,
            }

        output = client.run(model, params)
        images = _extract_output_urls(output)

        if not images:
            raise WaveSpeedServiceError(f"No images were returned by WaveSpeed. Last output: {output!r}")

        return CreateImageResponse(model=model, images=images)
    except Exception as e:
        raise wavespeed_error_from("WaveSpeed inpaint failed", e) from e


def _download_file_bytes(file_url: str) -> bytes:
    response = requests.get(file_url, timeout=120)
    response.raise_for_status()
    return response.content


def _upload_bytes_to_bucket(bucket: str, file_bytes: bytes, filename: str, content_type: str) -> str:
    supabase = get_supabase_client()
    if not supabase:
        raise WaveSpeedServiceError("Supabase client not initialized")

    try:
        supabase.storage.from_(bucket).upload(
            file=file_bytes,
            path=filename,
            file_options={"content-type": content_type}
        )
        return supabase.storage.from_(bucket).get_public_url(filename)
    except Exception as e:
        raise WaveSpeedServiceError(f"Failed to upload file to Supabase bucket '{bucket}': {str(e)}")


def upload_source_image(file_bytes: bytes, filename: str, content_type: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "png"
    safe_ext = ext if ext in {"png", "jpg", "jpeg", "webp"} else "png"
    storage_name = f"image_to_video_source_{uuid.uuid4().hex}.{safe_ext}"
    normalized_content_type = content_type or f"image/{'jpeg' if safe_ext == 'jpg' else safe_ext}"
    return _upload_bytes_to_bucket("output-images", file_bytes, storage_name, normalized_content_type)


def upload_source_video(file_bytes: bytes, filename: str, content_type: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "mp4"
    safe_ext = ext if ext in {"mp4", "mov", "webm"} else "mp4"
    storage_name = f"motion_transfer_source_{uuid.uuid4().hex}.{safe_ext}"
    normalized_content_type = content_type or f"video/{'mp4' if safe_ext == 'mp4' else safe_ext}"
    return _upload_bytes_to_bucket("input-videos", file_bytes, storage_name, normalized_content_type)


def _store_generated_video(video_url: str) -> str:
    video_bytes = _download_file_bytes(video_url)
    filename = f"wavespeed_{uuid.uuid4().hex}.mp4"
    return _upload_bytes_to_bucket("output-videos", video_bytes, filename, "video/mp4")


SEEDANCE_SHOT_MODEL = "bytedance/seedance-2.0/image-to-video"
WAVESPEED_API_URL = "https://api.wavespeed.ai/api/v3"


def _wavespeed_headers() -> dict[str, str]:
    api_key = os.getenv("WAVESPEED_API_KEY")
    if not api_key:
        raise WaveSpeedServiceError("WAVESPEED_API_KEY not configured")
    return {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}


def _prediction_data(response_data: object) -> dict[str, object]:
    if not isinstance(response_data, dict):
        raise WaveSpeedServiceError("WaveSpeed returned an invalid prediction response")
    data = response_data.get("data", response_data)
    if not isinstance(data, dict):
        raise WaveSpeedServiceError("WaveSpeed prediction response is missing data")
    return data


class UnconfirmedSubmissionError(WaveSpeedServiceError):
    """WaveSpeed never answered a paid request, so it may be running: sending it again could pay twice."""


def submit_prediction(model: str, payload: dict[str, object]) -> tuple[str, str]:
    """Start a paid job once and return its id and the URL to ask about it. Never repeats the request."""
    try:
        response = requests.post(f"{WAVESPEED_API_URL}/{model}", headers=_wavespeed_headers(), json=payload, timeout=60)
        response.raise_for_status()
        data = _prediction_data(response.json())
    except (requests.HTTPError, requests.ConnectTimeout) as error:
        raise wavespeed_error_from("Starting the video failed", error) from error
    except requests.RequestException as error:
        raise UnconfirmedSubmissionError(
            "The connection was lost while starting this video, so WaveSpeed may be making it anyway. "
            "Check your WaveSpeed history before rendering it again."
        ) from error

    prediction_id = data.get("id")
    urls = data.get("urls")
    result_url = urls.get("get") if isinstance(urls, dict) else None
    if not isinstance(prediction_id, str) or not prediction_id:
        raise WaveSpeedServiceError("WaveSpeed submission did not return a prediction ID")
    if not isinstance(result_url, str) or not result_url:
        result_url = f"{WAVESPEED_API_URL}/predictions/{prediction_id}/result"
    return prediction_id, result_url


def submit_seedance_shot_video(
    image_url: str,
    prompt: str,
    duration: int,
    resolution: str,
    aspect_ratio: str,
    generate_audio: bool,
) -> tuple[str, str]:
    return submit_prediction(SEEDANCE_SHOT_MODEL, {
        "image": image_url,
        "prompt": prompt,
        "duration": duration,
        "resolution": resolution,
        "aspect_ratio": aspect_ratio,
        "generate_audio": generate_audio,
        "enable_web_search": False,
    })


def get_prediction_result(result_url: str) -> dict[str, object]:
    try:
        response = requests.get(result_url, headers=_wavespeed_headers(), timeout=30)
        response.raise_for_status()
        return _prediction_data(response.json())
    except requests.RequestException as error:
        raise wavespeed_error_from("Checking the video failed", error) from error


def store_shot_video(video_bytes: bytes, project_id: str, shot_id: str, batch_id: str) -> tuple[str, str]:
    storage_path = f"shot-videos/{project_id}/{shot_id}/{batch_id}_{uuid.uuid4().hex}.mp4"
    public_url = _upload_bytes_to_bucket("output-videos", video_bytes, storage_path, "video/mp4")
    return public_url, storage_path


# Display names by model family: the WaveSpeed id without its last segment.
VIDEO_MODEL_NAMES: dict[str, str] = {
    "kwaivgi/kling-v2.6-std": "Kling 2.6 Std",
    "kwaivgi/kling-v3.0-pro": "Kling 3.0 Pro",
    "kwaivgi/kling-v3.0-std": "Kling 3",
    "kwaivgi/kling-v4.0": "Kling 4.0",
    "google/veo3.1": "Veo 3.1",
    "google/veo3.1-fast": "Veo 3.1 Fast",
    "google/veo3.1-lite": "Veo 3.1 Lite",
    "bytedance/seedance-2.0": "Seedance 2.0",
    "bytedance/seedance-2.5": "Seedance 2.5",
    "alibaba/wan-2.7": "Wan 2.7",
    "alibaba/wan-3.0": "Wan 3.0",
    "alibaba/happywan": "HappyWan",
    "sand-ai/magi-2": "MAGI-2 Preview",
}

# The longest clip each model family takes, in seconds, where it is past the usual 30.
DEFAULT_MAX_CLIP_SECONDS = 30
MAX_CLIP_SECONDS: dict[str, int] = {
    "alibaba/happywan": 45,
}


def _model_family(model_id: str) -> str:
    return model_id.rsplit("/", 1)[0] if model_id.count("/") >= 2 else model_id


def _video_model_name(model_id: str) -> str:
    return VIDEO_MODEL_NAMES.get(_model_family(model_id), model_id)


def _check_duration(model_id: str, seconds: int) -> None:
    """Raises ValueError when the model takes no clip this long."""
    most = MAX_CLIP_SECONDS.get(_model_family(model_id), DEFAULT_MAX_CLIP_SECONDS)
    if seconds > most:
        raise ValueError(f"{_video_model_name(model_id)} takes clips up to {most} seconds; {seconds} were asked for.")


def _build_text_to_video_params(request: CreateVideoRequest) -> dict[str, object]:
    _check_duration(request.model.value, request.duration)
    params: dict[str, object] = {
        "aspect_ratio": request.aspect_ratio,
        "duration": request.duration,
        "prompt": request.prompt,
    }

    if request.model.value == "kwaivgi/kling-v3.0-pro/text-to-video":
        params["cfg_scale"] = str(request.cfg_scale or 0.5)
        params["element_list"] = request.element_list if request.element_list is not None else []
        params["multi_prompt"] = request.multi_prompt if request.multi_prompt is not None else []
        if request.generate_audio is not None:
            params["sound"] = request.generate_audio
        if request.shot_type:
            params["shot_type"] = request.shot_type

    if request.model.value in ["google/veo3", "google/veo3.1-fast/text-to-video", "google/veo3.1-lite/text-to-video"]:
        if request.generate_audio is not None and request.model.value != "google/veo3.1-lite/text-to-video":
            params["generate_audio"] = request.generate_audio
        if request.resolution:
            params["resolution"] = request.resolution

    if request.model.value == "alibaba/wan-2.7/text-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.enable_prompt_expansion is not None:
            params["enable_prompt_expansion"] = request.enable_prompt_expansion
        if request.seed is not None:
            params["seed"] = request.seed

    # Seedance 2.5: 4-30s, 480p-4k; audio is on unless turned off.
    if request.model.value == "bytedance/seedance-2.5/text-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio

    # Kling 4.0: 3-30s, 720p-4k; always renders synchronized audio, no switch for it.
    if request.model.value == "kwaivgi/kling-v4.0/text-to-video":
        if request.resolution:
            params["resolution"] = request.resolution

    # Wan 3.0: 2-30s, 480p-1080p.
    if request.model.value == "alibaba/wan-3.0/text-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio
        if request.enable_prompt_expansion is not None:
            params["enable_prompt_expansion"] = request.enable_prompt_expansion
        if request.seed is not None:
            params["seed"] = request.seed

    # HappyWan (Wan 4.0): 2-45s, 480p-1080p; audio is on unless turned off.
    if request.model.value == "alibaba/happywan/text-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio

    # MAGI-2 Preview: 4-30s, always 1080p, so it takes no resolution; audio is on unless turned off.
    if request.model.value == "sand-ai/magi-2/text-to-video":
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio

    return params


def _build_image_to_video_params(request: CreateImageToVideoRequest) -> dict[str, object]:
    _check_duration(request.model.value, request.duration)
    params: dict[str, object] = {
        "duration": request.duration,
        "image": request.image_url,
        "prompt": request.prompt,
    }

    if request.model.value in {"kwaivgi/kling-v3.0-std/image-to-video", "google/veo3.1/image-to-video"}:
        params["aspect_ratio"] = request.aspect_ratio

    if request.model.value == "kwaivgi/kling-v3.0-std/image-to-video":
        if request.cfg_scale is not None:
            params["cfg_scale"] = request.cfg_scale
        if request.element_list is not None:
            params["element_list"] = request.element_list
        if request.multi_prompt is not None:
            params["multi_prompt"] = request.multi_prompt
        if request.shot_type:
            params["shot_type"] = request.shot_type

    if request.model.value == "google/veo3.1/image-to-video":
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio
        if request.resolution:
            params["resolution"] = request.resolution
        if request.last_image:
            params["last_image"] = request.last_image

    if request.model.value == "bytedance/seedance-2.0/image-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.last_image:
            params["last_image"] = request.last_image
        params["enable_web_search"] = False

    if request.model.value == "alibaba/wan-2.7/image-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.enable_prompt_expansion is not None:
            params["enable_prompt_expansion"] = request.enable_prompt_expansion
        if request.seed is not None:
            params["seed"] = request.seed
        if request.last_image:
            params["last_image"] = request.last_image

    # Seedance 2.5: output follows the input image's aspect ratio, so none is sent.
    if request.model.value == "bytedance/seedance-2.5/image-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio
        if request.last_image:
            params["last_image"] = request.last_image

    # Kling 4.0: always renders synchronized audio, no switch for it.
    if request.model.value == "kwaivgi/kling-v4.0/image-to-video":
        params["aspect_ratio"] = request.aspect_ratio
        if request.resolution:
            params["resolution"] = request.resolution
        if request.last_image:
            params["last_image"] = request.last_image

    # Wan 3.0: aspect ratio adapts to the input image when omitted.
    if request.model.value == "alibaba/wan-3.0/image-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio
        if request.enable_prompt_expansion is not None:
            params["enable_prompt_expansion"] = request.enable_prompt_expansion
        if request.seed is not None:
            params["seed"] = request.seed
        if request.last_image:
            params["last_image"] = request.last_image

    # HappyWan (Wan 4.0): 2-45s; output follows the input image's aspect ratio, so none is sent.
    if request.model.value == "alibaba/happywan/image-to-video":
        if request.resolution:
            params["resolution"] = request.resolution
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio
        if request.last_image:
            params["last_image"] = request.last_image

    # MAGI-2 Preview: 4-30s at 1080p; output follows the input image's aspect ratio.
    if request.model.value == "sand-ai/magi-2/image-to-video":
        if request.generate_audio is not None:
            params["generate_audio"] = request.generate_audio
        if request.last_image:
            params["last_image"] = request.last_image

    return params


@dataclass(frozen=True)
class ReferenceSpec:
    """How a text-to-video model takes reference media, from its WaveSpeed docs."""
    label: str
    # The endpoint called when references are attached; some models have a separate
    # reference-to-video endpoint, others take references on text-to-video itself.
    endpoint: str
    image_field: str | None
    video_field: str | None
    audio_field: str | None
    max_images: int
    max_videos: int
    max_audios: int
    # The audio field takes one URL rather than a list.
    single_audio: bool = False
    # Takes keep_original_sound when reference videos are attached.
    keeps_original_sound: bool = False


TEXT_TO_VIDEO_REFERENCES: dict[str, ReferenceSpec] = {
    # Takes references on text-to-video itself: 30 images, 10 videos and 10 audios (30s in all each).
    "bytedance/seedance-2.5/text-to-video": ReferenceSpec(
        label="Seedance 2.5", endpoint="bytedance/seedance-2.5/text-to-video",
        image_field="reference_images", video_field="reference_videos", audio_field="reference_audios",
        max_images=30, max_videos=10, max_audios=10,
    ),
    # Text-to-video takes none; reference-to-video takes 10 images, 5 videos and 3 audios.
    "kwaivgi/kling-v4.0/text-to-video": ReferenceSpec(
        label="Kling 4.0", endpoint="kwaivgi/kling-v4.0/reference-to-video",
        image_field="images", video_field="videos", audio_field="audios",
        max_images=10, max_videos=5, max_audios=3, keeps_original_sound=True,
    ),
    # Text-to-video takes none; reference-to-video takes 10 images, 5 videos and 5 audios.
    "alibaba/wan-3.0/text-to-video": ReferenceSpec(
        label="Wan 3.0", endpoint="alibaba/wan-3.0/reference-to-video",
        image_field="reference_images", video_field="reference_videos", audio_field="reference_audios",
        max_images=10, max_videos=5, max_audios=5,
    ),
    # Reference-to-video takes 50 images, 10 videos and 10 audios (2-45s each, 45s in all per kind).
    # Reference video seconds are billed on top of the output's.
    "alibaba/happywan/text-to-video": ReferenceSpec(
        label="HappyWan", endpoint="alibaba/happywan/reference-to-video",
        image_field="reference_images", video_field="reference_videos", audio_field="reference_audios",
        max_images=50, max_videos=10, max_audios=10,
    ),
    # Reference-to-video takes 10 images, 5 videos and 5 audios (2-30s each, 30s in all per kind).
    "sand-ai/magi-2/text-to-video": ReferenceSpec(
        label="MAGI-2 Preview", endpoint="sand-ai/magi-2/reference-to-video",
        image_field="images", video_field="videos", audio_field="audios",
        max_images=10, max_videos=5, max_audios=5,
    ),
    # One audio URL to guide the video.
    "alibaba/wan-2.7/text-to-video": ReferenceSpec(
        label="Wan 2.7", endpoint="alibaba/wan-2.7/text-to-video",
        image_field=None, video_field=None, audio_field="audio",
        max_images=0, max_videos=0, max_audios=1, single_audio=True,
    ),
}


def _model_label(model_id: str) -> str:
    spec = TEXT_TO_VIDEO_REFERENCES.get(model_id)
    return spec.label if spec else model_id


def build_text_to_video_call(request: CreateVideoRequest) -> tuple[str, dict[str, object]]:
    """The WaveSpeed endpoint and parameters for a text-to-video request, references included.

    Raises ValueError when the model takes no references of a kind that was sent, or fewer than were sent.
    """
    params = _build_text_to_video_params(request)
    model_id = request.model.value
    images = request.reference_images or []
    videos = request.reference_videos or []
    audios = request.reference_audios or []
    if not (images or videos or audios):
        return model_id, params

    spec = TEXT_TO_VIDEO_REFERENCES.get(model_id)
    label = _model_label(model_id)
    for kind, given, most in (
        ("images", images, spec.max_images if spec else 0),
        ("videos", videos, spec.max_videos if spec else 0),
        ("audio clips", audios, spec.max_audios if spec else 0),
    ):
        if len(given) > most:
            if most == 0:
                raise ValueError(f"{label} takes no reference {kind}.")
            raise ValueError(f"{label} takes up to {most} reference {kind}; {len(given)} were attached.")
    assert spec is not None  # every kind above was empty or allowed, so the model has a spec

    if images and spec.image_field:
        params[spec.image_field] = images
    if videos and spec.video_field:
        params[spec.video_field] = videos
        if spec.keeps_original_sound and request.keep_original_sound is not None:
            params["keep_original_sound"] = request.keep_original_sound
    if audios and spec.audio_field:
        params[spec.audio_field] = audios[0] if spec.single_audio else audios
    return spec.endpoint, params


def synthesize_video(request: CreateVideoRequest) -> str:
    """
    Calls WaveSpeed to generate a video and uploads the result to Supabase storage.
    """
    endpoint, params = build_text_to_video_call(request)

    try:
        client = _create_wavespeed_client()
        output = client.run(endpoint, params)
        video_url = output["outputs"][0]
    except Exception as e:
        raise wavespeed_error_from("Failed to generate video via WaveSpeed", e) from e

    try:
        return _store_generated_video(video_url)
    except Exception as e:
        raise WaveSpeedServiceError(f"Failed to upload generated video to Supabase: {str(e)}")


def synthesize_image_to_video(request: CreateImageToVideoRequest) -> str:
    params = _build_image_to_video_params(request)

    try:
        client = _create_wavespeed_client()
        output = client.run(request.model.value, params)
        video_url = output["outputs"][0]
    except Exception as e:
        raise wavespeed_error_from("Failed to generate image-to-video via WaveSpeed", e) from e

    try:
        return _store_generated_video(video_url)
    except Exception as e:
        raise WaveSpeedServiceError(f"Failed to upload generated image-to-video output to Supabase: {str(e)}")


def _build_motion_transfer_params(request: CreateMotionTransferRequest) -> dict[str, object]:
    params: dict[str, object] = {
        "image": request.image_url,
        "video": request.video_url,
    }
    
    if request.prompt:
        params["prompt"] = request.prompt
    elif request.model.value == "wavespeed-ai/wan-2.2/animate":
        params["prompt"] = "" # Wan requires prompt to exist

    if request.model.value == "kwaivgi/kling-v3.0-std/motion-control":
        params["character_orientation"] = request.character_orientation or "video"
        params["element_list"] = request.element_list if request.element_list is not None else []
        params["keep_original_sound"] = request.keep_original_sound if request.keep_original_sound is not None else True
        if request.shot_type:
            params["shot_type"] = request.shot_type
            
    elif request.model.value == "wavespeed-ai/wan-2.2/animate":
        params["mode"] = "animate"
        if request.resolution:
            params["resolution"] = request.resolution
        params["seed"] = request.seed if request.seed is not None else -1
        
    elif request.model.value == "wavespeed-ai/steady-dancer":
        if request.resolution:
            params["resolution"] = request.resolution
        params["seed"] = request.seed if request.seed is not None else -1

    return params


def synthesize_motion_transfer(request: CreateMotionTransferRequest) -> str:
    params = _build_motion_transfer_params(request)

    try:
        client = _create_wavespeed_client()
        output = client.run(request.model.value, params)
        video_url = output["outputs"][0]
    except Exception as e:
        raise wavespeed_error_from("Failed to generate motion-transfer via WaveSpeed", e) from e

    try:
        return _store_generated_video(video_url)
    except Exception as e:
        raise WaveSpeedServiceError(f"Failed to upload generated motion-transfer output to Supabase: {str(e)}")


def upload_source_audio(file_bytes: bytes, filename: str, content_type: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "mp3"
    safe_ext = ext if ext in {"mp3", "wav", "mpeg"} else "mp3"
    storage_name = f"lipsync_source_{uuid.uuid4().hex}.{safe_ext}"
    normalized_content_type = content_type or f"audio/{'mpeg' if safe_ext == 'mp3' else safe_ext}"
    return _upload_bytes_to_bucket("input-audios", file_bytes, storage_name, normalized_content_type)


REFERENCE_KINDS = ("image", "video", "audio")


def upload_reference_media(file_bytes: bytes, filename: str, content_type: str, kind: str) -> str:
    """Store a text-to-video reference file and return its public URL for WaveSpeed to fetch."""
    if kind == "image":
        return upload_source_image(file_bytes, filename, content_type)
    if kind == "video":
        return upload_source_video(file_bytes, filename, content_type)
    if kind == "audio":
        return upload_source_audio(file_bytes, filename, content_type)
    raise ValueError(f"Reference kind must be one of {', '.join(REFERENCE_KINDS)}; got {kind!r}.")


def _build_lipsync_params(request: CreateLipsyncRequest) -> dict[str, object]:
    params: dict[str, object] = {
        "seed": request.seed if request.seed is not None else -1
    }
    
    if request.model.value == "wavespeed-ai/infinitetalk-fast":
        params["audio"] = request.audio_url
        params["image"] = request.image_url
    elif request.model.value == "wavespeed-ai/infinitetalk-fast/multi":
        params["image"] = request.image_url
        params["left_audio"] = request.left_audio_url
        params["right_audio"] = request.right_audio_url
        params["order"] = request.order
    elif request.model.value == "wavespeed-ai/infinitetalk-fast/video-to-video":
        params["audio"] = request.audio_url
        params["video"] = request.video_url
    elif request.model.value == "wavespeed-ai/infinitetalk/video-to-video-multi":
        params["video"] = request.video_url
        params["left_audio"] = request.left_audio_url
        params["right_audio"] = request.right_audio_url
        params["order"] = request.order
        if request.resolution:
            params["resolution"] = request.resolution
    elif request.model.value == "wavespeed-ai/longcat-avatar":
        params["audio"] = request.audio_url
        params["image"] = request.image_url
        if request.resolution:
            params["resolution"] = request.resolution
            
    return params


def synthesize_lipsync(request: CreateLipsyncRequest) -> str:
    params = _build_lipsync_params(request)

    try:
        client = _create_wavespeed_client()
        output = client.run(request.model.value, params)
        video_url = output["outputs"][0]
    except Exception as e:
        raise wavespeed_error_from("Failed to generate lipsync via WaveSpeed", e) from e

    try:
        return _store_generated_video(video_url)
    except Exception as e:
        raise WaveSpeedServiceError(f"Failed to upload generated lipsync output to Supabase: {str(e)}")
