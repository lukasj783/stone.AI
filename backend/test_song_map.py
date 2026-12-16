import shutil
import subprocess
import unittest

import numpy as np

from services.song_audio import (
    SAMPLE_RATE,
    SongAudioError,
    decode_song,
    detect_tempo,
    energy_per_second,
    for_storage,
    waveform_peaks,
)
from services.song_lyrics import (
    clean_words,
    label_sections_from_lyrics,
    lines_from_words,
    split_lyrics,
    time_lyrics,
)
from services.song_sections import (
    beat_grid,
    check_user_sections,
    even_sections,
    parse_structure,
    section_energy,
    sections_from_structure,
)


def click_track(bpm: float, seconds: float, offset: float = 0.0) -> np.ndarray:
    samples = np.zeros(int(seconds * SAMPLE_RATE), dtype=np.float32)
    decay = np.exp(-np.arange(int(0.05 * SAMPLE_RATE)) / (0.01 * SAMPLE_RATE)).astype(np.float32)
    time = offset
    while time < seconds - 0.06:
        start = int(time * SAMPLE_RATE)
        samples[start:start + len(decay)] += decay
        time += 60 / bpm
    return samples


def heard(text: str, start: float, step: float = 0.4) -> list[dict]:
    return [
        {"text": word, "start": round(start + index * step, 3), "end": round(start + index * step + 0.3, 3)}
        for index, word in enumerate(text.split())
    ]


def tone(seconds: int, *output: str) -> bytes:
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"sine=440:duration={seconds}", *output, "pipe:1"],
        capture_output=True, check=True,
    ).stdout


class SongAudioTest(unittest.TestCase):
    def test_tempo_and_first_beat_of_a_steady_beat(self) -> None:
        for bpm in (77.0, 100.0, 128.0):
            tempo = detect_tempo(click_track(bpm, 30, offset=0.25))
            assert tempo is not None
            self.assertAlmostEqual(tempo.bpm, bpm, delta=0.6)
            self.assertAlmostEqual(tempo.offset, 0.25, delta=0.03)

    def test_no_tempo_in_silence_or_a_very_short_clip(self) -> None:
        self.assertIsNone(detect_tempo(np.zeros(SAMPLE_RATE * 30, dtype=np.float32)))
        self.assertIsNone(detect_tempo(click_track(120, 2)))

    def test_peaks_and_energy_follow_loudness(self) -> None:
        samples = np.concatenate([np.full(SAMPLE_RATE * 5, 0.1), np.full(SAMPLE_RATE * 5, 0.5)]).astype(np.float32)
        self.assertEqual(waveform_peaks(samples, 10), [0.2] * 5 + [1.0] * 5)
        self.assertEqual(energy_per_second(samples), [0.2] * 5 + [1.0] * 5)
        self.assertEqual(set(waveform_peaks(np.zeros(100, dtype=np.float32), 10)), {0.0})


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg is not installed")
class SongFileTest(unittest.TestCase):
    def test_common_audio_files_are_decoded(self) -> None:
        for output in (
            ("-f", "mp3"), ("-f", "wav"), ("-f", "flac"), ("-f", "ogg"),
            ("-f", "ipod", "-movflags", "frag_keyframe+empty_moov"),
        ):
            with self.subTest(output=output[1]):
                self.assertAlmostEqual(len(decode_song(tone(12, *output))) / SAMPLE_RATE, 12, delta=0.1)

    def test_songs_of_the_wrong_length_are_refused(self) -> None:
        with self.assertRaisesRegex(SongAudioError, "too short"):
            decode_song(tone(3, "-f", "mp3"))
        with self.assertRaisesRegex(SongAudioError, "too long"):
            decode_song(tone(605, "-ar", "8000", "-b:a", "8k", "-f", "mp3"))

    def test_files_that_are_not_audio_are_refused(self) -> None:
        playlist = b"#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:20\n#EXTINF:20,\nhttp://127.0.0.1:9/a.mp3\n#EXT-X-ENDLIST\n"
        for content in (b"not a song", playlist):
            with self.assertRaisesRegex(SongAudioError, "couldn't be read"):
                decode_song(content)

    def test_only_unusual_formats_are_converted_for_storage(self) -> None:
        mp3 = tone(12, "-f", "mp3")
        self.assertEqual(for_storage(mp3, "MP3"), (mp3, "mp3", "audio/mpeg"))
        converted, extension, content_type = for_storage(tone(12, "-f", "flac"), "flac")
        self.assertEqual((extension, content_type), ("mp3", "audio/mpeg"))
        self.assertAlmostEqual(len(decode_song(converted)) / SAMPLE_RATE, 12, delta=0.1)


class SongSectionsTest(unittest.TestCase):
    payload = {
        "bpm": 120,
        "beats": [round(0.5 * index, 2) for index in range(120)],
        "downbeats": [2.0 * index for index in range(30)],
        "segments": [
            {"start": 0.0, "end": 0.6, "label": "start"},
            {"start": 0.6, "end": 12.0, "label": "intro"},
            {"start": 12.0, "end": 30.0, "label": "verse"},
            {"start": 30.0, "end": 48.0, "label": "chorus"},
            {"start": 48.0, "end": 56.0, "label": "inst"},
            {"start": 56.0, "end": 60.0, "label": "end"},
        ],
    }

    def test_sections_cover_the_song_without_the_quiet_edges(self) -> None:
        sections = sections_from_structure(parse_structure(self.payload), 60)
        self.assertEqual(
            [(section["label"], section["start"], section["end"]) for section in sections],
            [("intro", 0.0, 12.0), ("verse", 12.0, 30.0), ("chorus", 30.0, 48.0), ("instrumental", 48.0, 60)],
        )

    def test_bpm_gets_its_decimals_from_the_beats(self) -> None:
        beats = [index * 60 / 103.6 for index in range(100)]
        beats.pop(40)  # a beat the model missed
        self.assertEqual(parse_structure({**self.payload, "bpm": 104, "beats": beats}).bpm, 103.6)
        # Beats that disagree with the BPM (half time) don't replace it.
        self.assertEqual(parse_structure({**self.payload, "bpm": 60}).bpm, 60)

    def test_an_answer_without_sections_is_refused(self) -> None:
        for payload in (None, [], {"bpm": 100, "segments": []}, {"segments": self.payload["segments"]}):
            with self.assertRaises(ValueError):
                parse_structure(payload)

    def test_user_sections_are_sorted_joined_up_and_checked(self) -> None:
        sections = check_user_sections([
            {"id": "b", "label": "chorus", "start": 20},
            {"id": "a", "label": "verse", "start": 3},
            {"id": "late", "label": "outro", "start": 99},
        ], 60)
        self.assertEqual([(s["id"], s["start"], s["end"]) for s in sections], [("a", 0.0, 20.0), ("b", 20.0, 60)])
        with self.assertRaisesRegex(ValueError, "Unknown section"):
            check_user_sections([{"id": "a", "label": "dance", "start": 0}], 60)
        with self.assertRaisesRegex(ValueError, "at least one"):
            check_user_sections([], 60)

    def test_a_sliver_gives_way_to_the_section_after_it(self) -> None:
        sections = check_user_sections([
            {"id": "a", "label": "verse", "start": 0}, {"id": "b", "label": "break", "start": 20},
            {"id": "c", "label": "chorus", "start": 20.4}, {"id": "d", "label": "outro", "start": 59.5},
        ], 60)
        self.assertEqual([(s["id"], s["start"], s["end"]) for s in sections], [("a", 0.0, 20.0), ("c", 20.0, 60)])

    def test_fallback_parts_are_eight_bars(self) -> None:
        sections = even_sections(120, 0.5, 60)
        self.assertEqual([section["start"] for section in sections], [0.0, 16.5, 32.5, 48.5])
        self.assertEqual(sections[-1]["end"], 60)
        self.assertTrue(all(section["label"] == "part" for section in even_sections(None, 0, 60)))

    def test_beat_grid_runs_both_ways_from_the_first_bar(self) -> None:
        beats, downbeats = beat_grid(120, 1.25, 5)
        self.assertEqual(beats, [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75, 4.25, 4.75])
        self.assertEqual(downbeats, [1.25, 3.25])
        self.assertEqual(beat_grid(120, 0, 2)[0], [0, 0.5, 1.0, 1.5])

    def test_section_energy(self) -> None:
        self.assertEqual(section_energy([0.2, 0.2, 1.0, 1.0], 2, 4), 1.0)
        self.assertEqual(section_energy([0.2, 0.4], 1.5, 9), 0.4)
        self.assertEqual(section_energy([], 0, 4), 0.0)


class SongLyricsTest(unittest.TestCase):
    def test_headings_are_not_lyrics(self) -> None:
        lines = split_lyrics(
            "[Verse 1]\nNakupenda sana\n\nKiitikio x2:\nWewe ni wangu\n[Guitar]\n[Chorus: Amina]\nMilele"
        )
        self.assertEqual(
            [(line["text"], line["section"]) for line in lines],
            [("Nakupenda sana", "verse"), ("Wewe ni wangu", "chorus"), ("Milele", "chorus")],
        )
        # A sung line that starts with a section word stays a lyric.
        self.assertEqual(split_lyrics("Break my heart again")[0]["text"], "Break my heart again")

    def test_pasted_lines_take_their_times_from_misheard_words(self) -> None:
        words = heard("nakupanda sana mpenzi", 10) + heard("wewe ni wangu milele", 14)
        lines = time_lyrics("Nakupenda sana, mpenzi!\nWewe ni wangu milele", words)
        self.assertEqual([(line["text"], line["start"], line["end"], line["timed"]) for line in lines], [
            ("Nakupenda sana, mpenzi!", 10, 11.1, True), ("Wewe ni wangu milele", 14, 15.5, True),
        ])

    def test_a_repeated_chorus_is_timed_each_time(self) -> None:
        words = heard("wewe ni wangu", 10) + heard("usiku na mchana", 20) + heard("wewe ni wangu", 30)
        lines = time_lyrics("Wewe ni wangu\nUsiku na mchana\nWewe ni wangu", words)
        self.assertEqual([line["start"] for line in lines], [10, 20, 30])

    def test_unheard_lines_sit_between_their_neighbours_as_guesses(self) -> None:
        words = heard("nakupenda sana", 10) + heard("wewe ni wangu", 20)
        lines = time_lyrics("Nakupenda sana\nTwende baharini\nTucheze pamoja\nWewe ni wangu", words)
        self.assertEqual([line["timed"] for line in lines], [True, False, False, True])
        self.assertEqual((lines[1]["start"], lines[2]["end"]), (10.7, 20))
        self.assertEqual(lines[1]["end"], lines[2]["start"])

    def test_unheard_lines_at_the_edges_get_a_typical_length(self) -> None:
        lines = time_lyrics("Twende baharini\nNakupenda sana\nTucheze pamoja", heard("nakupenda sana", 10))
        self.assertEqual([(line["start"], line["end"]) for line in lines], [(9.3, 10), (10, 10.7), (10.7, 11.4)])

    def test_a_stray_common_word_does_not_stretch_a_line(self) -> None:
        words = heard("na", 2) + heard("twende baharini leo", 30)
        line = time_lyrics("Na twende baharini leo", words)[0]
        self.assertEqual((line["start"], line["timed"]), (30, True))

    def test_nothing_heard_leaves_lines_without_times(self) -> None:
        lines = time_lyrics("Nakupenda\nMilele", [])
        self.assertEqual([(line["start"], line["timed"]) for line in lines], [(None, False), (None, False)])

    def test_heard_words_become_lines_at_pauses(self) -> None:
        payload = {"words": [
            {"text": "Nakupenda", "start": 1.0, "end": 1.5, "type": "word"},
            {"text": " ", "start": 1.5, "end": 1.6, "type": "spacing"},
            {"text": "sana", "start": 1.6, "end": 2.0, "type": "word"},
            {"text": "(guitar)", "start": 2, "end": 3, "type": "audio_event"},
            {"text": "Milele", "start": 4.0, "end": 4.5, "type": "word"},
            {"text": "lost", "type": "word"},
        ]}
        self.assertEqual(
            [(line["text"], line["start"], line["end"]) for line in lines_from_words(clean_words(payload))],
            [("Nakupenda sana", 1.0, 2.0), ("Milele", 4.0, 4.5)],
        )
        self.assertEqual(clean_words({"detail": "nope"}), [])

    def test_the_users_headings_name_the_sections(self) -> None:
        sections = [
            {"id": "a", "label": "verse", "start": 0, "end": 20},
            {"id": "b", "label": "break", "start": 20, "end": 40},
        ]
        lines = [
            {"text": "x", "section": "chorus", "start": 5, "end": 9, "timed": True},
            {"text": "y", "section": "bridge", "start": 21, "end": 25, "timed": False},
        ]
        labels = [section["label"] for section in label_sections_from_lyrics(sections, lines)]
        self.assertEqual(labels, ["chorus", "break"])


if __name__ == "__main__":
    unittest.main()
