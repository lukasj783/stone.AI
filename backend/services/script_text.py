"""A script as compact text lines for the model to read.

The character and object extractors read the whole script. Sent as JSON, every
block repeats its key names and carries "character_name": null, "parenthetical":
null and "metadata": {}, which the model is billed for and learns nothing from. The
same facts as one line per block cost far fewer input tokens:

    SCENE 0: INT. KITCHEN - NIGHT
    [ACTION] Rain on the window.
    [DIALOGUE] MARA (whispering): Who's there?
"""

from typing import Any


def _clean(value: Any) -> str:
    return " ".join(str(value).split()) if value not in (None, "") else ""


def _block_line(block: dict[str, Any]) -> str:
    block_type = _clean(block.get("block_type")).upper() or "TEXT"
    content = _clean(block.get("content"))
    label = _clean(block.get("character_name"))
    parenthetical = _clean(block.get("parenthetical")).strip("()").strip()
    if parenthetical:
        label = f"{label} ({parenthetical})".strip()
    metadata = block.get("metadata") if isinstance(block.get("metadata"), dict) else {}
    facts = ", ".join(f"{key}: {_clean(value)}" for key, value in metadata.items() if _clean(value))
    if facts:
        label = f"{label} {{{facts}}}".strip()
    return f"[{block_type}] {label}: {content}" if label else f"[{block_type}] {content}"


def script_as_text(screenplay: dict[str, Any]) -> str:
    """Scenes numbered from 0 (or by their ``scene_index``), one line per block."""
    sections = []
    for position, scene in enumerate(screenplay.get("scenes") or []):
        index = scene.get("scene_index", position)
        heading = _clean(scene.get("slugline_raw")) or _clean(scene.get("title"))
        lines = [f"SCENE {index}: {heading}" if heading else f"SCENE {index}"]
        lines.extend(_block_line(block) for block in scene.get("blocks") or [] if isinstance(block, dict))
        sections.append("\n".join(lines))
    return "\n\n".join(sections)
