"""Тесты MVP1: AGENTS-07 / 08 / 09.

Проверяют:
- AGENTS-07: пакет входа несёт research_id/snapshot_id/version и
  нормализует scout.profession в {name}; поведение при отсутствующих
  полях;
- AGENTS-08: стабильные ID узлов в рамках версии, дерево
  profession→function→task→action, маршрутизация через Backend;
- AGENTS-09: quality_review с секцией спорных утверждений и
  обнаружением потерянных ссылок + экспорт в Markdown.
"""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from synthesizer.main import app
from synthesizer.composer import compose_map
from synthesizer.quality_review import quality_review
from synthesizer.schemas import ComposeRequest


EXAMPLES_DIR = Path(__file__).resolve().parents[1] / "examples"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(
        "synthesizer.main.MAP_PATH", tmp_path / "map.json"
    )
    monkeypatch.setattr(
        "synthesizer.main.MAP_ROOT", tmp_path / "maps"
    )
    return TestClient(app)


def _minimal_scout(profession="Тестировщик", data_mode="real"):
    return {
        "profession": profession,
        "data_mode": data_mode,
        "vacancies": [],
        "forum_discussions": [],
    }


# --- AGENTS-07: пакет входа и нормализация ---

def test_compose_threads_research_ids_and_version(client):
    response = client.post(
        "/compose",
        json={
            "profession": "Бухгалтер",
            "level": "Middle",
            "transcript": [],
            "scout": _minimal_scout("Бухгалтер"),
            "research_id": "research-42",
            "snapshot_id": "snapshot-7",
            "version": 3,
        },
    )

    assert response.status_code == 200
    body = response.json()

    assert body["research_id"] == "research-42"
    assert body["snapshot_id"] == "snapshot-7"
    assert body["version"] == 3


def test_compose_normalizes_string_profession(client):
    # Scout передаёт profession как строку — должно нормализоваться в {name}.
    response = client.post(
        "/compose",
        json={
            "profession": "Бухгалтер",
            "transcript": [],
            "scout": {
                "profession": "Бухгалтер",
                "data_mode": "real",
                "vacancies": [],
                "forum_discussions": [],
            },
        },
    )

    assert response.status_code == 200
    assert response.json()["profession"] == "Бухгалтер"


def test_compose_handles_missing_fields(client):
    # Отсутствуют vacancies/forum/knowledge_base → карта из одного
    # узла профессии и вопросы методологу (AGENTS-07: test on missing field).
    response = client.post(
        "/compose",
        json={
            "profession": "Тестировщик",
            "transcript": [],
            "scout": {"profession": "Тестировщик"},
        },
    )

    assert response.status_code == 200
    body = response.json()

    assert len(body["nodes"]) == 1
    assert body["nodes"][0]["kind"] == "profession"
    assert body["methodologist_questions"]


# --- AGENTS-08: стабильные ID и дерево ---

def test_stable_node_ids_within_version():
    scout = {
        "data_mode": "mock",
        "vacancies": [{"id": "v-1"}],
        "forum_discussions": [{"id": "f-1"}],
    }
    transcript = [
        {
            "id": "msg-1",
            "speaker": "specialist",
            "text": "Я изучаю логи и исправляю код.",
            "version": 1,
            "is_mock": True,
        }
    ]

    first = compose_map("Python Developer", scout, transcript)
    second = compose_map("Python Developer", scout, transcript)

    first_ids = [n["id"] for n in first["nodes"]]
    second_ids = [n["id"] for n in second["nodes"]]

    assert first_ids == second_ids


def test_map_is_profession_function_task_action_tree():
    scout = {
        "data_mode": "real",
        "vacancies": [
            {
                "id": "v-1",
                "responsibilities": ["Пишет автотесты"],
            }
        ],
        "forum_discussions": [],
    }
    transcript = [
        {
            "id": "msg-1",
            "speaker": "specialist",
            "text": "Когда тест падает, я исправляю код и запускаю тесты.",
            "version": 1,
            "is_mock": False,
        }
    ]

    result = compose_map("QA Engineer", scout, transcript)
    nodes = {n["id"]: n for n in result["nodes"]}

    kinds = {n["kind"] for n in result["nodes"]}
    assert kinds == {"profession", "function", "task", "action"}

    # Родитель задачи — функция, родитель действия — задача.
    for node in result["nodes"]:
        if node["kind"] == "task":
            assert nodes[node["parent_id"]]["kind"] == "function"
        if node["kind"] == "action":
            assert nodes[node["parent_id"]]["kind"] == "task"


# --- AGENTS-09: quality_review и Markdown ---

def test_quality_review_flags_contested_claims():
    scout = {
        "data_mode": "real",
        "vacancies": [{"id": "v-1", "responsibilities": ["Делает X"]}],
        "forum_discussions": [],
    }
    result = compose_map("Специалист", scout, [])

    # Дерево содержит непроверенные задачи/действия.
    qr = quality_review(result)

    assert qr["status"] == "needs_review"
    assert qr["contested"]
    for item in qr["contested"]:
        assert item["node_id"]
        assert item["reason"]


def test_quality_review_detects_missing_source_link():
    broken = {
        "available_message_ids": [],
        "available_source_ids": [],
        "nodes": [
            {
                "id": "prof-1",
                "parent_id": None,
                "kind": "profession",
                "title": "Специалист",
                "operationality": "non_operational",
                "evidence": {
                    "evidence_message_ids": [],
                    "evidence_source_ids": ["vacancy:unknown-999"],
                    "quotes": [],
                },
                "review_status": "needs_review",
                "is_mock": False,
                "review_notes": [],
            }
        ],
    }

    qr = quality_review(broken)
    assert any(
        issue["type"] == "missing_source_link" for issue in qr["issues"]
    )


def test_markdown_export_contains_rationales(client):
    response = client.post(
        "/compose",
        json={
            "profession": "Бухгалтер",
            "transcript": [],
            "scout": _minimal_scout("Бухгалтер"),
        },
    )
    assert response.status_code == 200

    md_response = client.get("/export/markdown")
    assert md_response.status_code == 200

    md = md_response.text
    assert "# Карта деятельности: Бухгалтер" in md
    assert "Вопросы методологу" in md
    assert "Качество" in md


# --- AGENTS-07: примеры входных пакетов (min / full) ---

def test_min_example_validates():
    payload = json.loads(
        (EXAMPLES_DIR / "compose_min.json").read_text(encoding="utf-8")
    )
    request = ComposeRequest(**payload)
    assert request.profession == "Бухгалтер"
    assert request.transcript == []


def test_full_example_validates():
    payload = json.loads(
        (EXAMPLES_DIR / "compose_full.json").read_text(encoding="utf-8")
    )
    request = ComposeRequest(**payload)
    assert request.research_id == "research-2026-001"
    assert request.snapshot_id == "snapshot-2026-001-a"
    assert request.version == 2
    assert len(request.transcript) == 2
    assert request.scout["knowledge_base"]["id"] == "kb-3001"
