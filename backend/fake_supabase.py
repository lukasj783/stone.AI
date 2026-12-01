"""In-memory stand-in for the Supabase client's table queries, for tests.

Supports the chain the backend uses: table().select/insert/update/delete,
eq/in_/order/limit, then execute(). Inserted rows get an id and an increasing
created_at, like the real tables' defaults.
"""

from itertools import count
from types import SimpleNamespace
from typing import Any


class FakeQuery:
    def __init__(self, db: "FakeSupabase", table: str) -> None:
        self.db, self.table_name = db, table
        self.filters: list[tuple[str, Any, bool]] = []
        self.action, self.values, self.order_key, self.order_desc, self.limit_count = "select", None, None, False, None

    def select(self, *_columns):
        return self

    def insert(self, row):
        self.action, self.values = "insert", row
        return self

    def update(self, values):
        self.action, self.values = "update", values
        return self

    def delete(self):
        self.action = "delete"
        return self

    def eq(self, key, value):
        self.filters.append((key, value, False))
        return self

    def in_(self, key, values):
        self.filters.append((key, list(values), True))
        return self

    def order(self, key, desc=False):
        self.order_key, self.order_desc = key, desc
        return self

    def limit(self, count_):
        self.limit_count = count_
        return self

    def _matches(self, row: dict) -> bool:
        return all((row.get(k) in v) if is_in else (row.get(k) == v) for k, v, is_in in self.filters)

    def execute(self):
        rows = self.db.tables.setdefault(self.table_name, [])
        if self.action == "insert":
            new_rows = self.values if isinstance(self.values, list) else [self.values]
            stored = [self.db.stamp(dict(row)) for row in new_rows]
            rows.extend(stored)
            return SimpleNamespace(data=[dict(row) for row in stored])
        matched = [row for row in rows if self._matches(row)]
        if self.action == "update":
            for row in matched:
                row.update(self.values)
        elif self.action == "delete":
            self.db.tables[self.table_name] = [row for row in rows if row not in matched]
        if self.order_key:
            matched = sorted(matched, key=lambda row: row.get(self.order_key) or 0, reverse=self.order_desc)
        if self.limit_count is not None:
            matched = matched[: self.limit_count]
        return SimpleNamespace(data=[dict(row) for row in matched])


class FakeSupabase:
    def __init__(self, **tables: list[dict]) -> None:
        self._ids = count(1)
        self.tables = {name: [dict(row) for row in rows] for name, rows in tables.items()}

    def stamp(self, row: dict) -> dict:
        number = next(self._ids)
        row.setdefault("id", f"new-{number}")
        row.setdefault("created_at", f"2026-12-01T00:00:{number:02d}")
        return row

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self, name)
