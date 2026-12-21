import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from .BoyScout_AI import build_knowledge, corpus_audit, prepare_corpus, write_sqlite_staging
from .corpus import read_snapshot, read_source


PROFESSION = "Python Developer"
VACANCY = {
    "id": "vac-01",
    "profession": PROFESSION,
    "source": "trudvsem",
    "name": "Python Developer",
    "url": "https://example.com/vac-01",
    "responsibilities": "проверяет ответы",
    "published_at": "2025-11-20T08:00:00+00:00",
    "collected_at": "2025-11-21T08:00:00+00:00",
    "is_mock": False,
}
DISCUSSION = {
    "id": "habr-02",
    "profession": PROFESSION,
    "source": "habr_qna",
    "title": "Проверка Python",
    "text": "Как проверить ответы?",
    "url": "https://example.com/habr-02",
    "is_mock": False,
}


class CorpusTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db = Path(directory.name) / "corpus.sqlite"

    def save(self, vacancies, discussions=()):
        verified, forum, diagnostics = prepare_corpus(vacancies, discussions)
        write_sqlite_staging(self.db, {
            "schema_version": 1,
            "generated_at": "2025-11-21T08:00:00+00:00",
            "vacancies": verified,
            "forum_discussions": forum,
            "knowledge_bases": [build_knowledge(PROFESSION, verified, forum)],
            "scout_audit": corpus_audit(vacancies, discussions, diagnostics),
        })
        return read_snapshot(self.db, PROFESSION)

    def test_only_real_records_and_raw_audit_survive_reopen(self):
        old = {key: value for key, value in VACANCY.items() if key != "is_mock"}
        old["id"] = "legacy"
        mock = dict(VACANCY, id="mock", is_mock=True)
        snapshot = self.save([VACANCY, old, mock], [DISCUSSION])
        self.assertEqual(
            [row["source_id"] for row in snapshot["sources"]],
            ["discussion:habr_qna:habr-02", "vacancy:trudvsem:vac-01"],
        )
        self.assertEqual(
            [(row["provenance"], row["is_mock"]) for row in snapshot["diagnostics"]],
            [("unknown", None), ("mock", True)],
        )
        with closing(sqlite3.connect(self.db)) as connection:
            raw, = connection.execute("SELECT raw_inputs FROM scout_snapshots").fetchone()
            stored, = connection.execute("SELECT count(*) FROM boyscout_vacancies").fetchone()
        self.assertEqual(stored, 1)
        self.assertEqual(json.loads(raw)[1]["record"], old)
        self.assertEqual(
            read_snapshot(self.db, PROFESSION, snapshot["snapshot_id"]),
            snapshot,
        )

    def test_previous_citation_survives_refresh_and_wrong_snapshot_is_absent(self):
        a = self.save([VACANCY], [DISCUSSION])
        new = dict(VACANCY, responsibilities="проверяет ответы и ошибки")
        b = self.save([new])
        evidence = a["knowledge_base"]["responsibility_examples"][0]
        source_id = evidence["source_id"]
        old = read_source(read_snapshot(self.db, PROFESSION, evidence["snapshot_id"]), source_id)
        current = read_source(b, source_id)
        self.assertEqual(old["text"], "проверяет ответы")
        self.assertEqual(current["text"], "проверяет ответы и ошибки")
        self.assertEqual(old["source_version"], evidence["source_version"])
        self.assertNotEqual(old["source_version"], current["source_version"])
        self.assertIsNone(read_source(b, source_id, evidence["source_version"]))
        self.assertIsNone(read_source(b, "discussion:habr_qna:habr-02"))
        self.assertIsNone(read_snapshot(self.db, "Java Developer", a["snapshot_id"]))

    def test_legacy_empty_database_and_unavailable_database_are_distinct(self):
        with self.assertRaises(sqlite3.OperationalError):
            read_snapshot(self.db, PROFESSION)
        with closing(sqlite3.connect(self.db)) as connection:
            connection.execute("CREATE TABLE legacy (id INTEGER)")
        self.assertIsNone(read_snapshot(self.db, PROFESSION))


if __name__ == "__main__":
    unittest.main()
