"""Timing the lyrics: matching the words a user pasted to the words heard in the song.

Speech models mishear sung words, above all in Swahili and slang, so the pasted text is what
is shown and the heard words only supply the times. Words are matched in order and by
similarity, and lines nobody could hear are placed between their neighbours and marked as
guesses.
"""

import re
import unicodedata
from collections.abc import Mapping, Sequence
from difflib import SequenceMatcher
from functools import lru_cache
from typing import Any

SECTION_WORDS = {
    "intro": "intro", "utangulizi": "intro",
    "verse": "verse", "ubeti": "verse", "aya": "verse",
    "pre-chorus": "pre-chorus", "prechorus": "pre-chorus", "pre chorus": "pre-chorus",
    "chorus": "chorus", "hook": "chorus", "refrain": "chorus", "kiitikio": "chorus", "korasi": "chorus",
    "bridge": "bridge", "daraja": "bridge",
    "instrumental": "instrumental", "interlude": "instrumental",
    "solo": "solo", "break": "break",
    "outro": "outro", "mwisho": "outro",
}
_NAMES = "|".join(sorted((re.escape(word) for word in SECTION_WORDS), key=len, reverse=True))
_REPEAT = r"(?:[x×]\s*\d+|\d+\s*[x×])"
HEADING = re.compile(rf"^[\[(]?\s*({_NAMES})\b\s*\d*\s*{_REPEAT}?\s*[\])]?\s*:?\s*$", re.IGNORECASE)
# "[Chorus: Amina]" and other notes in square brackets are never sung.
BRACKET_LINE = re.compile(r"^\[(.*)\]$")
BRACKET_HEADING = re.compile(rf"\s*({_NAMES})\b", re.IGNORECASE)

MIN_SIMILARITY = 0.6
# Extra score for matching neighbours with neighbours, so a common word like "na" doesn't
# match one far away.
RUN_BONUS = 0.4
MAX_GAP_IN_LINE = 3.0
MIN_MATCHED_SHARE = 0.4

LINE_GAP_SECONDS = 0.7
MAX_LINE_WORDS = 10
MAX_LINE_SECONDS = 7.0


def _plain(word: str) -> str:
    folded = unicodedata.normalize("NFKD", word).casefold()
    return "".join(character for character in folded if character.isalnum())


def split_lyrics(text: str) -> list[dict[str, Any]]:
    """Lyric lines from pasted text, each with the section heading it sits under, if any."""
    lines: list[dict[str, Any]] = []
    section: str | None = None
    for raw in text.splitlines():
        line = " ".join(raw.split())
        if not line:
            continue
        heading = HEADING.match(line)
        if heading:
            section = SECTION_WORDS[heading.group(1).lower()]
            continue
        bracket = BRACKET_LINE.match(line)
        if bracket:
            named = BRACKET_HEADING.match(bracket.group(1))
            section = SECTION_WORDS[named.group(1).lower()] if named else section
            continue
        lines.append({"text": line, "section": section})
    return lines


def clean_words(payload: Any) -> list[dict[str, Any]]:
    """``[{text, start, end}]`` from ElevenLabs Scribe's answer; spaces and sounds are left out."""
    words = payload.get("words") if isinstance(payload, Mapping) else None
    cleaned = []
    for word in words or []:
        if not isinstance(word, Mapping) or word.get("type") != "word":
            continue
        text, start, end = str(word.get("text") or "").strip(), word.get("start"), word.get("end")
        if text and isinstance(start, int | float) and isinstance(end, int | float):
            cleaned.append({"text": text, "start": round(float(start), 3), "end": round(float(max(start, end)), 3)})
    return sorted(cleaned, key=lambda word: word["start"])


def lines_from_words(words: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Group heard words into lines at pauses and full stops, when no lyrics were pasted."""
    groups: list[list[Mapping[str, Any]]] = []
    for word in words:
        line = groups[-1] if groups else None
        if (
            line is None
            or word["start"] - line[-1]["end"] >= LINE_GAP_SECONDS
            or len(line) >= MAX_LINE_WORDS
            or word["end"] - line[0]["start"] > MAX_LINE_SECONDS
            or line[-1]["text"].endswith((".", "?", "!"))
        ):
            groups.append([word])
        else:
            line.append(word)
    return [
        {"text": " ".join(word["text"] for word in line), "start": line[0]["start"], "end": line[-1]["end"], "timed": True}
        for line in groups
    ]


@lru_cache(maxsize=1_000_000)  # every pair of different words in a 10-minute song
def _similarity(first: str, second: str) -> float:
    if first == second:
        return 1.0
    if min(len(first), len(second)) < 3:
        return 0.0
    # Letters in common, in any order, limit how similar the words can be; most pairs stop here.
    shared = sum(min(first.count(letter), second.count(letter)) for letter in set(first))
    if 2 * shared < MIN_SIMILARITY * (len(first) + len(second)):
        return 0.0
    ratio = SequenceMatcher(None, first, second, autojunk=False).ratio()
    return ratio if ratio >= MIN_SIMILARITY else 0.0


def _match_words(written: Sequence[str], heard: Sequence[str]) -> list[tuple[int, int]]:
    """Pairs ``(written index, heard index)``, in order, with the best total similarity."""
    rows, columns = len(written), len(heard)
    best = [[0.0] * (columns + 1) for _ in range(rows + 1)]
    # The best score that ends by matching this very pair; 0 when the words don't match.
    paired = [[0.0] * (columns + 1) for _ in range(rows + 1)]
    for row in range(1, rows + 1):
        for column in range(1, columns + 1):
            similarity = _similarity(written[row - 1], heard[column - 1])
            if similarity:
                run = paired[row - 1][column - 1]
                paired[row][column] = similarity + max(best[row - 1][column - 1], run + RUN_BONUS if run else 0.0)
            best[row][column] = max(paired[row][column], best[row - 1][column], best[row][column - 1])

    pairs: list[tuple[int, int]] = []
    row, column = rows, columns
    in_run = False
    while row and column:
        if in_run or (paired[row][column] and paired[row][column] >= best[row][column]):
            pairs.append((row - 1, column - 1))
            run = paired[row - 1][column - 1]
            in_run = bool(run) and run + RUN_BONUS >= best[row - 1][column - 1]
            row, column = row - 1, column - 1
        elif best[row - 1][column] >= best[row][column - 1]:
            row -= 1
        else:
            column -= 1
    return pairs[::-1]


def _closest_group(words: Sequence[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """The largest run of words without a long pause: the rest of the matches are strays."""
    groups: list[list[Mapping[str, Any]]] = []
    for word in words:
        if groups and word["start"] - groups[-1][-1]["end"] <= MAX_GAP_IN_LINE:
            groups[-1].append(word)
        else:
            groups.append([word])
    return max(groups, key=len) if groups else []


def time_lyrics(text: str, words: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Pasted lyrics as ``[{text, section, start, end, timed}]``.

    ``timed`` is False for lines that weren't heard: they get a place between their
    neighbours, or no time at all when nothing in the song was heard.
    """
    lines = split_lyrics(text)
    written: list[str] = []
    line_of_word: list[int] = []
    sizes = [0] * len(lines)
    for index, line in enumerate(lines):
        for word in line["text"].split():
            plain = _plain(word)
            if plain:
                written.append(plain)
                line_of_word.append(index)
                sizes[index] += 1

    found: dict[int, list[Mapping[str, Any]]] = {}
    for written_index, heard_index in _match_words(written, [_plain(word["text"]) for word in words]):
        found.setdefault(line_of_word[written_index], []).append(words[heard_index])

    timed: list[dict[str, Any]] = []
    for index, line in enumerate(lines):
        group = _closest_group(found.get(index, []))
        heard = bool(group) and len(group) >= max(1, sizes[index] * MIN_MATCHED_SHARE)
        timed.append({
            **line,
            "start": group[0]["start"] if heard else None,
            "end": group[-1]["end"] if heard else None,
            "timed": heard,
        })
    _place_unheard(timed)
    return timed


def _place_unheard(lines: list[dict[str, Any]]) -> None:
    """Spread runs of unheard lines over the time between the heard lines around them."""
    lengths = sorted(line["end"] - line["start"] for line in lines if line["timed"])
    if not lengths:
        return
    typical = lengths[len(lengths) // 2] or 2.0
    index = 0
    while index < len(lines):
        if lines[index]["timed"]:
            index += 1
            continue
        stop = index
        while stop < len(lines) and not lines[stop]["timed"]:
            stop += 1
        count = stop - index
        # At least one side is a heard line, because at least one line was heard.
        if index == 0:
            after = lines[stop]["start"]
            before = max(0.0, after - typical * count)
        else:
            before = lines[index - 1]["end"]
            after = lines[stop]["start"] if stop < len(lines) else before + typical * count
        step = max(0.0, after - before) / count
        for place in range(count):
            lines[index + place]["start"] = round(before + step * place, 3)
            lines[index + place]["end"] = round(before + step * (place + 1), 3)
        index = stop


def label_sections_from_lyrics(
    sections: Sequence[Mapping[str, Any]], lines: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    """Trust the user's own headings ([Chorus], Ubeti 1) over the model's section names."""
    labelled = []
    for section in sections:
        seconds: dict[str, float] = {}
        for line in lines:
            if not line.get("section") or not line.get("timed"):
                continue
            overlap = min(line["end"], section["end"]) - max(line["start"], section["start"])
            if overlap > 0:
                seconds[line["section"]] = seconds.get(line["section"], 0.0) + overlap
        label = section["label"]
        if seconds:
            winner = max(seconds, key=lambda name: seconds[name])
            if seconds[winner] >= 0.6 * sum(seconds.values()):
                label = winner
        labelled.append({**section, "label": label})
    return labelled
