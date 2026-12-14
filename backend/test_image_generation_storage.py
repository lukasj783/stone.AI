import unittest

from services.image_generation_storage import (
    array_contains_filter,
    delete_image_result,
    image_extension,
    is_saved_image_url,
    saved_image_filename,
)

SAVED_BASE = "https://project.supabase.co/storage/v1/object/public/output-images/"


class FakeQuery:
    def __init__(self, table: "FakeTable"):
        self.table = table
        self.action = "select"
        self.values: dict | None = None
        self.match_id = None
        self.contains = None

    def select(self, _columns):
        self.action = "select"
        return self

    def filter(self, column, operator, value):
        assert column == "result_images" and operator == "cs"
        self.contains = value
        return self

    def update(self, values):
        self.action, self.values = "update", values
        return self

    def delete(self):
        self.action = "delete"
        return self

    def eq(self, column, value):
        assert column == "id"
        self.match_id = value
        return self

    def execute(self):
        rows = self.table.rows
        if self.action == "select":
            data = [dict(row) for row in rows if array_contains_filter_matches(self.contains, row["result_images"])]
        elif self.action == "update":
            for row in rows:
                if row["id"] == self.match_id:
                    row.update(self.values)
            data = []
        else:
            self.table.rows = [row for row in rows if row["id"] != self.match_id]
            data = []
        return type("Result", (), {"data": data})()


def array_contains_filter_matches(filter_value, images):
    return any(array_contains_filter(image) == filter_value for image in images)


class FakeTable:
    def __init__(self, rows):
        self.rows = rows


class FakeBucket:
    def __init__(self, removed: list):
        self.removed = removed

    def get_public_url(self, filename):
        return SAVED_BASE + filename

    def remove(self, filenames):
        self.removed.extend(filenames)


class FakeSupabase:
    def __init__(self, rows):
        self.images = FakeTable(rows)
        self.removed: list[str] = []
        self.storage = type("Storage", (), {"from_": lambda _self, _bucket: FakeBucket(self.removed)})()

    def table(self, name):
        assert name == "image_generations"
        return FakeQuery(self.images)


class SavedImageNameTest(unittest.TestCase):
    def test_same_provider_url_gives_the_same_name(self):
        url = "https://cdn.provider.ai/out/abc.webp?sig=1"
        self.assertEqual(saved_image_filename(url), saved_image_filename(url))
        self.assertTrue(saved_image_filename(url).endswith(".webp"))

    def test_unknown_extension_falls_back_to_png(self):
        self.assertEqual(image_extension("https://cdn.provider.ai/out/abc?format=jpg"), "png")
        self.assertEqual(image_extension("https://cdn.provider.ai/out/ABC.JPG"), "jpg")

    def test_saved_urls_are_recognised(self):
        self.assertTrue(is_saved_image_url(SAVED_BASE + "x.png"))
        self.assertFalse(is_saved_image_url("https://cdn.provider.ai/x.png"))

    def test_filter_quotes_commas_and_quotes(self):
        self.assertEqual(array_contains_filter('a,b"c'), '{"a,b\\"c"}')


class DeleteImageResultTest(unittest.TestCase):
    def test_provider_url_deletes_its_saved_copy_and_keeps_the_others(self):
        provider = "https://cdn.provider.ai/out/one.png"
        saved = SAVED_BASE + saved_image_filename(provider)
        other = SAVED_BASE + "other.png"
        supabase = FakeSupabase([{"id": 1, "result_images": [saved, other]}])

        self.assertEqual(delete_image_result(supabase, provider), 1)

        self.assertEqual(supabase.images.rows, [{"id": 1, "result_images": [other]}])
        self.assertEqual(supabase.removed, [saved_image_filename(provider)])

    def test_last_image_deletes_the_row(self):
        saved = SAVED_BASE + "only.png"
        supabase = FakeSupabase([{"id": 7, "result_images": [saved]}, {"id": 8, "result_images": [SAVED_BASE + "b.png"]}])

        self.assertEqual(delete_image_result(supabase, saved), 1)

        self.assertEqual([row["id"] for row in supabase.images.rows], [8])
        self.assertEqual(supabase.removed, ["only.png"])

    def test_unsaved_image_changes_nothing(self):
        supabase = FakeSupabase([{"id": 1, "result_images": [SAVED_BASE + "keep.png"]}])
        self.assertEqual(delete_image_result(supabase, "https://cdn.provider.ai/never-saved.png"), 0)
        self.assertEqual(len(supabase.images.rows), 1)


if __name__ == "__main__":
    unittest.main()
