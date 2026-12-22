"""INTEGRATION-02/03: контрольный снимок python-control-v1 и стыки
source_id → fact_id → message_id → action_id → zun_id.

Проверяется без обращения к сети:
- точный дубликат вакансии отбрасывается;
- снимок воспроизводится из файла, источники открываются по source_id и source_version;
- подмена цитаты в копии снимка обнаруживается (версия и текст не совпадают);
- тезис без источника и чужой ID отклоняются;
- цепочка доказательств доходит от Scout-источника до действия и ЗУН карты.
"""

import copy
import hashlib
import json
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from database import db_manager as db
from database import db_manager
from Boyscout import corpus
from Boyscout.BoyScout_AI import prepare_corpus, build_knowledge
from backend.facts_builder import build_facts
from synthesizer import main as synth
from synthesizer.contracts import normalized_map


FIXTURE = Path(__file__).resolve().parents[2] / "data" / "python-control-v1.json"
PROFESSION = "Python Developer"


def _fixture():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def _prepare(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "control.db")
    monkeypatch.setattr(db, "TEST_DB_PATH", tmp_path / "control_test.db")
    monkeypatch.setattr(synth, "MAP_PATH", tmp_path / "map.json")
    monkeypatch.setattr(synth, "MAP_ROOT", tmp_path / "maps")
    db.init_db()
    data = _fixture()
    vacancies, discussions, diagnostics = prepare_corpus(
        copy.deepcopy(data["raw_vacancies"]), copy.deepcopy(data["raw_discussions"])
    )
    knowledge = build_knowledge(PROFESSION, vacancies, discussions)
    return data, vacancies, discussions, diagnostics, knowledge


def test_control_snapshot_offline_dedup_and_traceability(tmp_path, monkeypatch):
    before = hashlib.sha256(FIXTURE.read_bytes()).hexdigest()
    data, vacancies, discussions, diagnostics, knowledge = _prepare(tmp_path, monkeypatch)

    # Дубликат вакансии отбрасывается, обсуждение сохраняется.
    assert len(vacancies) == 1
    assert vacancies[0]["external_id"] == "vac-1"
    assert vacancies[0]["source_id"] == "vacancy:trudvsem:vac-1"
    assert len(discussions) == 1
    assert discussions[0]["source_id"] == "discussion:habr_qna:q-1"
    assert discussions[0]["answers"][0]["text"].startswith("Сверяю фактический ответ API")

    connection = db.get_connection()
    try:
        snapshot = corpus.create_snapshot(
            connection,
            PROFESSION,
            vacancies + discussions,
            raw_inputs=[],
            diagnostics=diagnostics,
            knowledge=knowledge,
        )
        connection.commit()
    finally:
        connection.close()

    assert snapshot["snapshot_id"]
    by_id = {source["source_id"]: source for source in snapshot["sources"]}
    assert set(by_id) == set(data["expected_sources"])
    for source_id, fragment in data["expected_sources"].items():
        source = corpus.read_source(snapshot, source_id, by_id[source_id]["source_version"])
        assert source is not None
        assert source["text"] == fragment

    # Снимок воспроизводится из БД по ID без обращения к площадкам.
    reopened = corpus.read_snapshot(db.DB_PATH, PROFESSION, snapshot["snapshot_id"])
    assert reopened is not None
    assert reopened["snapshot_id"] == snapshot["snapshot_id"]
    assert [s["source_id"] for s in reopened["sources"]] == sorted(data["expected_sources"])

    # Подмена цитаты в копии снимка обнаруживается: версия не совпадает с текстом.
    tampered = copy.deepcopy(reopened)
    for source in tampered["sources"]:
        if source["source_id"] == "discussion:habr_qna:q-1":
            source["text"] = source["text"].replace("Проверяю", "Проверял")
    tampered_source = next(s for s in tampered["sources"] if s["source_id"] == "discussion:habr_qna:q-1")
    versioned = {k: v for k, v in tampered_source.items() if k not in ("snapshot_id", "source_version")}
    tampered_version = hashlib.sha256(corpus._json(versioned).encode("utf-8")).hexdigest()
    assert tampered_version != by_id["discussion:habr_qna:q-1"]["source_version"]
    tampered_source["source_version"] = tampered_version
    assert corpus.read_source(tampered, "discussion:habr_qna:q-1", tampered_version) is not None
    assert corpus.read_source(tampered, "discussion:habr_qna:q-1", by_id["discussion:habr_qna:q-1"]["source_version"]) is None
    original_discussion_text = next(
        s["text"] for s in reopened["sources"] if s["source_id"] == "discussion:habr_qna:q-1"
    )
    assert tampered_source["text"] != original_discussion_text

    # Исходный файл контрольного снимка не изменился.
    assert hashlib.sha256(FIXTURE.read_bytes()).hexdigest() == before


def test_control_facts_and_chain_source_to_zun(tmp_path, monkeypatch):
    data, vacancies, discussions, diagnostics, knowledge = _prepare(tmp_path, monkeypatch)
    connection = db.get_connection()
    try:
        snapshot = corpus.create_snapshot(
            connection, PROFESSION, vacancies + discussions, diagnostics=diagnostics, knowledge=knowledge
        )
        connection.commit()
    finally:
        connection.close()

    client = TestClient(db_manager and __import__("Boyscout.server", fromlist=["app"]).app)
    research = client.post("/api/researches", json={"profession": PROFESSION, "level": "Junior"})
    assert research.status_code == 200
    research_id = research.json()["research_id"]
    attached = client.post(
        f"/api/researches/{research_id}/snapshots",
        json={"scout_snapshot_id": snapshot["snapshot_id"]},
    )
    assert attached.status_code == 200
    snapshot_id = attached.json()["snapshot_id"]

    # Факты строятся по снимку исследования и ссылаются на те же source_id.
    facts = build_facts(PROFESSION, research_id, snapshot_id)["facts"]
    fact_source_ids = {sid for fact in facts for sid in fact["evidence_ids"]}
    assert set(data["expected_sources"]) <= fact_source_ids
    fragments = "\n".join(fact["fragment"] for fact in facts)
    assert data["expected_sources"]["vacancy:trudvsem:vac-1"] in fragments
    assert data["expected_sources"]["discussion:habr_qna:q-1"] in fragments

    # Интервью и утверждение с доказательством, привязанным к source_id.
    source_id = "discussion:habr_qna:q-1"
    action_text = data["control_action"]
    transcript = [
        {"id": "M1", "speaker": "interviewer", "text": "Как вы проверяете API перед релизом?"},
        {"id": "M2", "speaker": "specialist", "text": action_text, "source_ids": [source_id]},
    ]
    sources = [
        {
            "source_id": s["source_id"],
            "id": s["source_id"],
            "source": s["source"],
            "source_type": s["source_type"],
            "text": s["text"],
            "url": s.get("url", ""),
            "snapshot_id": s.get("snapshot_id"),
            "source_version": s.get("source_version"),
        }
        for s in snapshot["sources"]
    ]
    packet = {
        "profession": PROFESSION,
        "level": "Junior",
        "transcript": transcript,
        "sources": sources,
        "scout": {
            "profession": {"name": PROFESSION},
            "data_mode": "real",
            "snapshot_id": snapshot_id,
            "vacancies": [
                {**s, "id": s["source_id"]}
                for s in snapshot["sources"]
                if s["source_type"] == "vacancy"
            ],
            "forum_discussions": [
                {**s, "id": s["source_id"]}
                for s in snapshot["sources"]
                if s["source_type"] == "discussion"
            ],
            "knowledge_base": knowledge,
        },
        "assertions": [
            {
                "assertion": action_text,
                "question_id": "M2",
                "evidence_ids": [source_id],
                "status": "needs_review",
            }
        ],
    }
    composed = TestClient(synth.app).post("/compose", json=packet)
    assert composed.status_code == 200, composed.text
    result = composed.json()
    action = next(node for node in result["nodes"] if node["kind"] == "action")
    assert action["title"] == action_text
    assert "M2" in action["evidence"]["evidence_message_ids"]
    assert source_id in action["evidence"]["evidence_source_ids"]

    # ЗУН крепится к тому же action_id; контракт карты пропускает всю цепочку.
    result["zun_items"] = [
        {
            "id": "Z-control-1",
            "kind": "skill",
            "description": "Проверка контракта ответа API",
            "assessment": "Сверка с OpenAPI и проверка обязательных полей",
        }
    ]
    result["action_zun_links"] = [
        {
            "id": "AZ-control-1",
            "zun_id": "Z-control-1",
            "action_id": action["id"],
            "rationale": "Подтверждает контроль качества API",
            "assessment": "Сверка с OpenAPI и проверка обязательных полей",
            "origin": "manual",
            "review_status": "needs_review",
        }
    ]
    checked = normalized_map(result)
    assert any(link["action_id"] == action["id"] for link in checked["action_zun_links"])

    # Чужой source_id в доказательствах действия отклоняется контрактом.
    broken = copy.deepcopy(result)
    for node in broken["nodes"]:
        if node["id"] == action["id"]:
            node["evidence"]["evidence_source_ids"].append("vacancy:trudvsem:missing")
    with pytest.raises(HTTPException) as error:
        normalized_map(broken)
    assert error.value.status_code == 422

    # Тезис без источника (чужой evidence_id в утверждении) отклоняется ещё на сборке.
    unsourced = copy.deepcopy(packet)
    unsourced["assertions"] = [
        {
            "assertion": data["unsourced_thesis"],
            "question_id": "M2",
            "evidence_ids": ["vacancy:trudvsem:missing"],
            "status": "needs_review",
        }
    ]
    unsourced["transcript"][1]["text"] = data["unsourced_thesis"]
    rejected = TestClient(synth.app).post("/compose", json=unsourced)
    assert rejected.status_code == 422

    # Неверный тип scout.profession отклоняется на границе контракта.
    bad = copy.deepcopy(packet)
    bad["scout"]["profession"] = 123
    assert TestClient(synth.app).post("/compose", json=bad).status_code == 422
