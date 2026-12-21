"""Тесты backend-эндпоинтов агентов (AGENTS-04 / AGENTS-05).

Проверяют контракт разбора ответов Persona Builder и Interviewer
при обоих форматах (согласованном {"ok","data"} и сыром).
n8n не запускается — клиент замокан.
"""

import pytest
from fastapi.testclient import TestClient

import database.db_manager as dbm
import backend.main as backend_main
from backend import n8n_client as n8n_client_mod


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "modeusaristo_test.sqlite"
    monkeypatch.setattr(dbm, "DB_PATH", db_file)
    monkeypatch.setattr(dbm, "TEST_DB_PATH", db_file)

    with TestClient(backend_main.app) as client:
        yield client


def test_persona_parses_agreed_format(client, monkeypatch):
    def fake_build_persona(packet):
        return {
            "ok": True,
            "data": {
                "persona": {
                    "role_boundaries": ["Тестирует ПО"],
                    "functions": ["Функциональное тестирование"],
                    "hypotheses": ["Автоматизирует регресс"],
                    "gaps": ["Нет данных по нагрузочному"],
                }
            },
        }

    monkeypatch.setattr(
        backend_main.n8n_client, "build_persona", fake_build_persona
    )

    resp = client.post("/api/ai/persona", json={"profession": "Python Developer"})
    assert resp.status_code == 200
    persona = resp.json()["persona"]
    assert "Функциональное тестирование" in persona["functions"]
    assert persona["gaps"]


def test_persona_parses_raw_format(client, monkeypatch):
    def fake_build_persona(packet):
        # Сырой ответ воркфлоу без обёртки ok/data.
        return {
            "functions": ["Разработка API"],
            "hypotheses": ["Использует FastAPI"],
            "gaps": [],
            "role_boundaries": [],
        }

    monkeypatch.setattr(
        backend_main.n8n_client, "build_persona", fake_build_persona
    )

    resp = client.post("/api/ai/persona", json={"profession": "Python Developer"})
    assert resp.status_code == 200
    assert "Разработка API" in resp.json()["persona"]["functions"]


def test_interviewer_parses_agreed_and_raw(client, monkeypatch):
    agreed = {"ok": True, "data": {"question": "Какой фреймворк используете?"}}
    raw = {"question": "Как проверяете контракты API?"}

    for payload in (agreed, raw):
        def fake_get_question(message, history):
            return payload

        monkeypatch.setattr(
            backend_main.n8n_client, "get_question", fake_get_question
        )

        resp = client.post(
            "/api/ai/question",
            json={
                "message": "Привет",
                "history": [{"id": "m1", "role": "user", "content": "Привет"}],
                "functions": ["Функциональное тестирование"],
            },
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["question"]
        assert body["assertion"]["question_id"] == "m1"


def test_agent_endpoints_fail_gracefully_without_n8n(client, monkeypatch):
    # Имитируем недоступность n8n (ConnectionError -> RuntimeError -> 502).
    def down(*args, **kwargs):
        raise RuntimeError("Не удалось подключиться к n8n.")

    monkeypatch.setattr(backend_main.n8n_client, "build_persona", down)

    resp = client.post("/api/ai/persona", json={"profession": "Python Developer"})
    assert resp.status_code == 502
