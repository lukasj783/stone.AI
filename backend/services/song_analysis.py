"""A music video project's song: storing it, analysing it in the background, saving edits.

Uploading a song decodes it straight away (length, waveform, loudness), then four paid steps
run on a worker thread in this backend process:

* ``vocals`` and ``structure`` at the same time, then
* ``lyrics`` on the separated vocals, then
* ``director``, which hears the song and proposes the video for the sections and lyrics found.

Each step's result is saved as soon as it is there, and a failed step never loses the others:
without a structure the song gets its tempo from the samples and plain 8-bar parts. Running
the analysis again repeats only the steps that didn't finish, so a paid step isn't bought twice.

Every run has its own ``run_id`` and only writes while the row still carries it, so replacing
the song stops the old run from touching the new one.
"""

import logging
import threading
import uuid
from collections.abc import Callable, Iterable, Mapping
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import PurePosixPath
from typing import Any
from urllib.parse import urlparse

from core.provider_errors import describe_error
from core.supabase_client import require_supabase_client
from core.supabase_records import as_records
from services import music_director, song_models
from services.music_video_references import list_references
from services.song_audio import (
    SAMPLE_RATE,
    Samples,
    decode_song,
    detect_tempo,
    energy_per_second,
    for_listening,
    for_storage,
    waveform_peaks,
)
from services.song_lyrics import clean_words, label_sections_from_lyrics, lines_from_words, time_lyrics
from services.song_sections import (
    beat_grid,
    check_user_sections,
    even_sections,
    parse_structure,
    section_energy,
    sections_from_structure,
)
from services.wavespeed_service import _download_file_bytes, _upload_bytes_to_bucket

logger = logging.getLogger(__name__)

SONGS = "music_video_songs"
PLANS = "music_video_plans"
STEPS = ("vocals", "structure", "lyrics", "director")
MAX_SONG_BYTES = 200 * 1024 * 1024
MAX_LYRICS_CHARS = 20_000
MAX_LYRIC_LINES = 600
MAX_SECTIONS = 80
INTERRUPTED_MESSAGE = "The analysis stopped because the backend restarted. Run it again to continue; finished steps are kept."


class SongBusyError(RuntimeError):
    """The song can't be changed right now (being analysed, or replaced by another one)."""


class SongNotFoundError(LookupError):
    """The project has no song yet."""


class _Superseded(Exception):
    """Another run took over this project's song."""


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _extension(name: str) -> str:
    return PurePosixPath(urlparse(name).path).suffix.lstrip(".").lower()


# ── Runs in this process ─────────────────────────────────────────────────────

_pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="song-analysis")
_live_lock = threading.Lock()
_live_runs: set[str] = set()


def is_live(run_id: str) -> bool:
    with _live_lock:
        return run_id in _live_runs


def start_run(run_id: str, work: Callable[[], None]) -> None:
    with _live_lock:
        _live_runs.add(run_id)

    def counted() -> None:
        try:
            work()
        finally:
            with _live_lock:
                _live_runs.discard(run_id)

    _pool.submit(counted)


# ── Reading ──────────────────────────────────────────────────────────────────

def _row(project_id: str) -> dict[str, Any] | None:
    response = require_supabase_client().table(SONGS).select("*").eq("project_id", project_id).limit(1).execute()
    rows = as_records(response.data)
    return rows[0] if rows else None


def _require_row(project_id: str) -> dict[str, Any]:
    row = _row(project_id)
    if row is None:
        raise SongNotFoundError("This project has no song yet. Upload one first.")
    return row


def song_view(row: Mapping[str, Any]) -> dict[str, Any]:
    """A song row as the API returns it: energy added to sections, dead runs shown as stopped."""
    view = {key: value for key, value in row.items() if key != "words"}
    view["sections"] = [
        {**section, "energy": section_energy(row["energy"], section["start"], section["end"])} for section in row["sections"]
    ]
    view["has_heard_words"] = bool(row["words"])
    if row["direction"]:
        view["direction"] = {key: value for key, value in row["direction"].items() if key != "based_on"}
        view["direction"]["is_outdated"] = row["direction"]["based_on"] != music_director.song_fingerprint(row)
    if row["status"] == "running" and not is_live(row["run_id"]):
        view["status"] = "failed"
        view["error_message"] = INTERRUPTED_MESSAGE
        view["steps"] = {
            name: {"status": "waiting", "message": None} if step["status"] == "running" else step
            for name, step in row["steps"].items()
        }
    return view


def get_song(project_id: str) -> dict[str, Any] | None:
    row = _row(project_id)
    return song_view(row) if row else None


# ── Starting an analysis ─────────────────────────────────────────────────────

def _waiting() -> dict[str, Any]:
    return {"status": "waiting", "message": None}


def add_song(project_id: str, *, filename: str, content: bytes, lyrics: str, language: str | None) -> dict[str, Any]:
    """Store a song as the project's song (replacing any earlier one) and start analysing it."""
    if len(content) > MAX_SONG_BYTES:
        raise ValueError(f"The file is too large: the limit is {MAX_SONG_BYTES // 1024 // 1024} MB.")
    _check_lyrics(lyrics)
    client = require_supabase_client()
    if not as_records(client.table("projects").select("id").eq("id", project_id).limit(1).execute().data):
        raise ValueError("That project doesn't exist any more.")

    samples = decode_song(content)
    stored, extension, content_type = for_storage(content, _extension(filename))
    audio_url = _upload_bytes_to_bucket("input-audios", stored, f"song_{uuid.uuid4().hex}.{extension}", content_type)

    # A shot plan's times belong to the song it was cut to.
    client.table(PLANS).delete().eq("project_id", project_id).execute()
    run_id = str(uuid.uuid4())
    response = client.table(SONGS).upsert({
        "project_id": project_id, "run_id": run_id, "status": "running",
        "steps": {step: _waiting() for step in STEPS}, "error_message": None,
        "file_name": filename or f"song.{extension}", "audio_url": audio_url, "vocals_url": None,
        "duration": round(len(samples) / SAMPLE_RATE, 3), "language": language or None,
        "bpm": None, "beat_offset": 0, "beats": [], "downbeats": [],
        "peaks": waveform_peaks(samples), "energy": energy_per_second(samples),
        "sections": [], "user_lyrics": lyrics, "words": [], "lyric_lines": time_lyrics(lyrics, []),
        "direction": None, "director_note": "", "confirmed_at": None,
    }, on_conflict="project_id").execute()
    row = as_records(response.data)[0]
    start_run(run_id, lambda: _SongRun(row, STEPS, samples).run())
    return song_view(row)


def steps_to_run(row: Mapping[str, Any], requested: Iterable[str] | None) -> tuple[str, ...]:
    """The steps asked for, or else those that didn't finish, or else all of them."""
    if requested is not None:
        wanted = set(requested)
        if not wanted or not wanted <= set(STEPS):
            raise ValueError(f"Steps must be one or more of {', '.join(STEPS)}")
        return tuple(step for step in STEPS if step in wanted)
    unfinished = tuple(step for step in STEPS if row["steps"].get(step, {}).get("status") != "done")
    return unfinished or STEPS


def analyse_again(
    project_id: str, steps: Iterable[str] | None, language: str | None, director_note: str | None = None,
) -> dict[str, Any]:
    """Run some steps again; with ``steps`` None, the ones that didn't finish (or all when all did).

    ``language`` and ``director_note`` None keep what was set before; an empty language lets the
    model detect it. Only asking the director again leaves the confirmed song map confirmed.
    """
    row = _require_row(project_id)
    if row["status"] == "running" and is_live(row["run_id"]):
        raise SongBusyError("The song is already being analysed.")
    to_run = steps_to_run(row, steps)
    run_id = str(uuid.uuid4())
    changes = {
        "run_id": run_id, "status": "running", "error_message": None,
        "confirmed_at": row["confirmed_at"] if to_run == ("director",) else None,
        "director_note": row["director_note"] if director_note is None else director_note.strip(),
        "language": row["language"] if language is None else (language.strip() or None),
        "steps": {**{step: _waiting() for step in STEPS}, **row["steps"], **{step: _waiting() for step in to_run}},
    }
    # The old run_id in the filter lets only one of two simultaneous requests through.
    response = (
        require_supabase_client().table(SONGS).update(changes)
        .eq("project_id", project_id).eq("run_id", row["run_id"]).execute()
    )
    rows = as_records(response.data)
    if not rows:
        raise SongBusyError("The song is already being analysed.")
    start_run(run_id, lambda: _SongRun(rows[0], to_run).run())
    return song_view(rows[0])


# ── The background run ───────────────────────────────────────────────────────

class _SongRun:
    def __init__(self, row: Mapping[str, Any], steps: tuple[str, ...], samples: Samples | None = None) -> None:
        self.row = dict(row)
        self.steps = steps
        self.samples = samples
        self._lock = threading.Lock()

    def _save(self, **changes: Any) -> None:
        """Write to the row while it still belongs to this run."""
        response = (
            require_supabase_client().table(SONGS).update(changes)
            .eq("project_id", self.row["project_id"]).eq("run_id", self.row["run_id"]).execute()
        )
        rows = as_records(response.data)
        if not rows:
            raise _Superseded
        self.row = rows[0]

    def _mark(self, step: str, status: str, message: str | None = None, **results: Any) -> None:
        with self._lock:
            steps = {**self.row["steps"], step: {"status": status, "message": message}}
            self._save(steps=steps, **results)

    def _step(self, name: str, work: Callable[[], dict[str, Any]], fallback: Callable[[], dict[str, Any]] | None = None) -> None:
        if name not in self.steps:
            return
        self._mark(name, "running")
        try:
            results = work()
        except Exception as error:  # noqa: BLE001 - one step failing must not lose the others
            logger.warning("Song step %s failed for project %s", name, self.row["project_id"], exc_info=True)
            self._mark(name, "failed", describe_error(error), **(fallback() if fallback else {}))
            return
        self._mark(name, "done", **results)

    def run(self) -> None:
        try:
            with ThreadPoolExecutor(max_workers=2, thread_name_prefix="song-step") as pool:
                listening = [
                    pool.submit(self._step, "vocals", self._vocals),
                    pool.submit(self._step, "structure", self._structure, self._fallback_structure),
                ]
            for step in listening:
                step.result()
            self._step("lyrics", self._lyrics)
            if "structure" in self.steps:
                self._save(sections=label_sections_from_lyrics(self.row["sections"], self.row["lyric_lines"]))
            self._step("director", self._direction)
            self._save(status="ready")
        except _Superseded:
            logger.info("Song analysis %s was replaced by a newer one", self.row["run_id"])
        except Exception as error:  # noqa: BLE001 - a thread must not die silently
            logger.exception("Song analysis crashed for project %s", self.row["project_id"])
            try:
                self._save(status="failed", error_message=f"The analysis stopped: {describe_error(error)}")
            except Exception:  # noqa: BLE001 - the database may be what failed; the run then shows as stopped
                logger.exception("Could not mark song analysis %s failed", self.row["run_id"])

    def _vocals(self) -> dict[str, Any]:
        temporary_url = song_models.isolate_vocals(self.row["audio_url"])
        content, extension, content_type = for_storage(_download_file_bytes(temporary_url), _extension(temporary_url))
        name = f"song_vocals_{uuid.uuid4().hex}.{extension}"
        return {"vocals_url": _upload_bytes_to_bucket("input-audios", content, name, content_type)}

    def _structure(self) -> dict[str, Any]:
        structure = parse_structure(song_models.analyse_structure(self.row["audio_url"]))
        duration = self.row["duration"]
        offset = (structure.downbeats or structure.beats or [0.0])[0]
        beats, downbeats = structure.beats, structure.downbeats
        if not beats or not downbeats:
            beats, downbeats = beat_grid(structure.bpm, offset, duration)
        return {
            "bpm": structure.bpm, "beat_offset": offset, "beats": beats, "downbeats": downbeats,
            "sections": sections_from_structure(structure, duration),
        }

    def _fallback_structure(self) -> dict[str, Any]:
        """Tempo from the samples and even parts; a structure from an earlier run is kept."""
        if self.row["sections"]:
            return {}
        samples = self.samples if self.samples is not None else decode_song(_download_file_bytes(self.row["audio_url"]))
        duration = self.row["duration"]
        tempo = detect_tempo(samples)
        if tempo is None:
            return {"sections": even_sections(None, 0, duration)}
        beats, downbeats = beat_grid(tempo.bpm, tempo.offset, duration)
        return {
            "bpm": tempo.bpm, "beat_offset": tempo.offset, "beats": beats, "downbeats": downbeats,
            "sections": even_sections(tempo.bpm, tempo.offset, duration),
        }

    def _lyrics(self) -> dict[str, Any]:
        # The voice alone is heard better; the whole song still works when it couldn't be separated.
        url = self.row["vocals_url"] or self.row["audio_url"]
        answer = song_models.transcribe_song(_download_file_bytes(url), _extension(url), self.row["language"])
        words = clean_words(answer)
        return {"words": words, "lyric_lines": lyric_lines(self.row["user_lyrics"], words)}


    def _direction(self) -> dict[str, Any]:
        song = self.row
        direction = music_director.direct_song(
            for_listening(_download_file_bytes(song["audio_url"])), song,
            list_references(song["project_id"]), song["director_note"],
        )
        return {"direction": {**direction, "based_on": music_director.song_fingerprint(song)}}


# ── Saving edits ─────────────────────────────────────────────────────────────

def lyric_lines(user_lyrics: str, words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return time_lyrics(user_lyrics, words) if user_lyrics.strip() else lines_from_words(words)


def _check_lyrics(lyrics: str) -> None:
    if len(lyrics) > MAX_LYRICS_CHARS or len(lyrics.splitlines()) > MAX_LYRIC_LINES * 2:
        raise ValueError("Those lyrics are too long for one song.")


def _check_lines(lines: list[dict[str, Any]], duration: float) -> list[dict[str, Any]]:
    checked = []
    for line in lines:
        text = " ".join(line["text"].split())
        if not text:
            continue
        start, end = line.get("start"), line.get("end")
        if (start is None) != (end is None):
            raise ValueError(f"The line '{text}' needs both a start and an end time.")
        if start is not None and not 0 <= start <= end <= duration + 0.5:
            raise ValueError(f"The line '{text}' ends before it starts or lies outside the song.")
        checked.append({
            "text": text, "section": line.get("section"), "start": start, "end": end,
            "timed": bool(line.get("timed")) and start is not None,
        })
    return checked


def _check_direction(direction: Mapping[str, Any], row: Mapping[str, Any]) -> dict[str, Any]:
    """The user's version of the proposal; it stays tied to the song it was made for."""
    if not row["direction"]:
        raise ValueError("There is no proposal to change yet. Ask the music director first.")
    known = {section["section_id"] for section in row["direction"]["sections"]}
    if not {section["section_id"] for section in direction["sections"]} <= known:
        raise ValueError("That section isn't part of the proposal. Reload the page, then edit.")
    return {**direction, "based_on": row["direction"]["based_on"]}


def song_changes(row: Mapping[str, Any], edits: Mapping[str, Any]) -> dict[str, Any]:
    """The columns to write for a user's edits, checked against the song they belong to."""
    changes: dict[str, Any] = {}
    duration = row["duration"]
    if edits.get("sections") is not None:
        changes["sections"] = check_user_sections(edits["sections"], duration)
    if edits.get("user_lyrics") is not None:
        # New lyrics are matched to the words already heard, so this costs nothing.
        _check_lyrics(edits["user_lyrics"])
        changes["user_lyrics"] = edits["user_lyrics"]
        changes["lyric_lines"] = lyric_lines(edits["user_lyrics"], row["words"])
    elif edits.get("lyric_lines") is not None:
        changes["lyric_lines"] = _check_lines(edits["lyric_lines"], duration)
    if edits.get("bpm") is not None or edits.get("beat_offset") is not None:
        bpm = edits["bpm"] if edits.get("bpm") is not None else row["bpm"]
        offset = edits["beat_offset"] if edits.get("beat_offset") is not None else row["beat_offset"]
        if not bpm:
            raise ValueError("Set the BPM before the first beat.")
        beats, downbeats = beat_grid(bpm, offset, duration)
        changes.update(bpm=bpm, beat_offset=offset, beats=beats, downbeats=downbeats)
    if edits.get("direction") is not None:
        changes["direction"] = _check_direction(edits["direction"], row)
    if edits.get("confirmed") is not None:
        if edits["confirmed"] and not (changes.get("sections") or row["sections"]):
            raise ValueError("The song has no sections to confirm yet.")
        changes["confirmed_at"] = _now() if edits["confirmed"] else None
    return changes


def save_song(project_id: str, run_id: str, edits: Mapping[str, Any]) -> dict[str, Any]:
    """Save the user's corrections to the song they were looking at (``run_id``)."""
    row = _require_row(project_id)
    if row["status"] == "running" and is_live(row["run_id"]):
        raise SongBusyError("Wait for the analysis to finish before editing the song map.")
    if row["run_id"] != run_id:
        raise SongBusyError("This song was replaced or analysed again since you opened it. Reload it, then edit.")
    changes = song_changes(row, edits)
    if not changes:
        return song_view(row)
    response = (
        require_supabase_client().table(SONGS).update(changes)
        .eq("project_id", project_id).eq("run_id", run_id).execute()
    )
    rows = as_records(response.data)
    if not rows:
        raise SongBusyError("This song was replaced or analysed again since you opened it. Reload it, then edit.")
    return song_view(rows[0])
