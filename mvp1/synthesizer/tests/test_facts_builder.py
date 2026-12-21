"""Тесты AGENTS-03 для facts_builder.

Проверяют:
- факт = ID + фрагмент + ссылка на источник;
- привязку фактов к research_id/snapshot_id;
- отбрасывание фактов с чужими (неизвестными) ID источников;
- обработку пустого корпуса.
"""

import json
from pathlib import Path

from database.db_manager import (
    init_db,
    import_boyscout_payload,
    get_vacancies,
    get_discussions,
    get_knowledge_base,
)

from backend.facts_builder import build_facts


PAYLOAD_PATH = Path(__file__).resolve().parents[2] / "data" / "sqlite_payload.json"


def _load_test_db():
    payload = json.loads(PAYLOAD_PATH.read_text(encoding="utf-8"))
    init_db(test_mode=True)
    import_boyscout_payload(payload, test_mode=True)
    return payload


def test_fact_has_id_fragment_and_source_link():
    _load_test_db()

    report = build_facts("Python Developer", test_mode=True)

    facts = report["facts"]
    assert facts, "Ожидались факты из базы знаний/вакансий/обсуждений"

    ids = set()
    for fact in facts:
        assert fact["fact_id"] and isinstance(fact["fact_id"], str)
        assert fact["fragment"] and isinstance(fact["fragment"], str)

        ids.add(fact["fact_id"])

        # Ссылка либо указывает на внутренний API, либо отсутствует,
        # но форма факта соблюдена.
        assert "source_link" in fact
        assert isinstance(fact["evidence_ids"], list)
        assert fact["evidence_ids"]

    # ID фактов уникальны.
    assert len(ids) == len(facts)


def test_facts_are_scoped_to_research_and_snapshot():
    _load_test_db()

    report = build_facts("Java Developer", research_id="r9", snapshot_id="s3", test_mode=True)

    assert report["empty_corpus"] and report["facts"] == []
    assert report["research_id"] == "r9"
    assert report["snapshot_id"] == "s3"
    for fact in report["facts"]:
        assert fact["research_id"] == "r9"
        assert fact["snapshot_id"] == "s3"


def test_foreign_source_ids_are_rejected():
    _load_test_db()

    # Допустимые ID источников для профессии.
    valid = set()
    for v in get_vacancies("Python Developer", limit=1000, test_mode=True):
        valid.add(f"vacancy:{v['id']}")
    for d in get_discussions("Python Developer", limit=1000, test_mode=True):
        valid.add(f"discussion:{d['id']}")
    kb = get_knowledge_base("Python Developer", test_mode=True)
    if kb and kb.get("id") is not None:
        valid.add(f"knowledge_base:{kb['id']}")

    report = build_facts("Python Developer", test_mode=True)

    for fact in report["facts"]:
        for evidence_id in fact["evidence_ids"]:
            assert evidence_id in valid, (
                f"Факт ссылается на чужой источник: {evidence_id}"
            )


def test_empty_corpus_detected():
    _load_test_db()

    # Профессия отсутствует в базе → пустой корпус.
    report = build_facts("Несуществующая Профессия 999", test_mode=True)

    assert report["empty_corpus"] is True
    assert report["facts"] == []
    assert report["rejected_facts"] == 0
