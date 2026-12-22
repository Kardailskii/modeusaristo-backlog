"""Тесты backend-API для исследований, снимков и карт (AGENTS-07 / AGENTS-09).

Проверяют контракт эндпоинтов на тестовой SQLite-БД, без запуска n8n.
"""

import uuid

import pytest
from fastapi.testclient import TestClient

import database.db_manager as dbm
import backend.main as backend_main


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "modeusaristo_test.sqlite"
    monkeypatch.setattr(dbm, "DB_PATH", db_file)
    monkeypatch.setattr(dbm, "TEST_DB_PATH", db_file)

    with TestClient(backend_main.app) as client:
        yield client


def test_research_lifecycle(client):
    # Создание исследования.
    create = client.post(
        "/api/researches",
        json={"profession": "Python Developer", "level": "Middle"},
    )
    assert create.status_code == 200
    research_id = create.json()["research_id"]
    assert research_id.startswith("research-")

    # Получение параметров.
    got = client.get(f"/api/researches/{research_id}")
    assert got.status_code == 200
    assert got.json()["profession"] == "Python Developer"

    # 404 для несуществующего.
    assert client.get("/api/researches/nope").status_code == 404


def test_snapshot_created_from_saved_corpus(client):
    create = client.post(
        "/api/researches",
        json={"profession": "Java Developer", "level": "Junior"},
    )
    research_id = create.json()["research_id"]

    snap = client.post(f"/api/researches/{research_id}/snapshots", json={})
    assert snap.status_code == 200
    snapshot_id = snap.json()["snapshot_id"]
    assert snapshot_id.startswith("snapshot-")

    got = client.get(
        f"/api/researches/{research_id}/snapshots/{snapshot_id}"
    )
    assert got.status_code == 200
    assert "vacancies" in got.json()["sources"]


def test_map_persistence_and_versioning(client):
    create = client.post(
        "/api/researches",
        json={"profession": "Data Analyst", "level": "Senior"},
    )
    research_id = create.json()["research_id"]
    snap = client.post(
        f"/api/researches/{research_id}/snapshots",
        json={"sources": {"vacancies": [{"id": "v1"}]}},
    )
    snapshot_id = snap.json()["snapshot_id"]

    map_body = {
        "profession": "Data Analyst",
        "nodes": [{"id": "n1", "kind": "profession", "title": "Data Analyst"}],
        "version": 1,
    }

    save = client.post(
        "/api/maps",
        json={
            "research_id": research_id,
            "snapshot_id": snapshot_id,
            "version": 1,
            "map": map_body,
        },
    )
    assert save.status_code == 200
    map_id = save.json()["map_id"]
    assert map_id.startswith("map-")

    # Список версий.
    listing = client.get(f"/api/maps?research_id={research_id}")
    assert listing.status_code == 200
    assert len(listing.json()) == 1

    # Получение конкретной карты.
    got = client.get(f"/api/maps/{map_id}")
    assert got.status_code == 200
    assert got.json()["map"]["profession"] == "Data Analyst"


def test_expected_version_prevents_lost_update(client):
    create = client.post(
        "/api/researches",
        json={"profession": "Business Analyst", "level": "Middle"},
    )
    research_id = create.json()["research_id"]
    snap = client.post(
        f"/api/researches/{research_id}/snapshots",
        json={"sources": {"vacancies": [{"id": "v1"}]}},
    )
    snapshot_id = snap.json()["snapshot_id"]

    def body(version):
        return {
            "profession": "Business Analyst",
            "nodes": [
                {"id": "n1", "kind": "profession", "title": "Business Analyst"}
            ],
            "version": version,
        }

    first = client.post(
        "/api/maps",
        json={
            "research_id": research_id,
            "snapshot_id": snapshot_id,
            "version": 1,
            "expected_version": 0,
            "map": body(1),
        },
    )
    assert first.status_code == 200
    first_id = first.json()["map_id"]

    stale = client.post(
        "/api/maps",
        json={
            "research_id": research_id,
            "snapshot_id": snapshot_id,
            "version": 2,
            "expected_version": 0,
            "map": body(2),
        },
    )
    assert stale.status_code == 409
    detail = stale.json()["detail"]
    assert detail["actual_version"] == 1
    assert detail["map_id"] == first_id
    # Потерянная правка не перезаписала первую версию.
    assert len(client.get(f"/api/maps?research_id={research_id}").json()) == 1

    fresh = client.post(
        "/api/maps",
        json={
            "research_id": research_id,
            "snapshot_id": snapshot_id,
            "version": 2,
            "expected_version": 1,
            "map": body(2),
        },
    )
    assert fresh.status_code == 200
    assert len(client.get(f"/api/maps?research_id={research_id}").json()) == 2


def test_map_validation_rejects_empty_nodes(client):
    create = client.post(
        "/api/researches",
        json={"profession": "QA Engineer", "level": "Junior"},
    )
    research_id = create.json()["research_id"]
    snap = client.post(f"/api/researches/{research_id}/snapshots", json={})
    snapshot_id = snap.json()["snapshot_id"]

    bad = client.post(
        "/api/maps",
        json={
            "research_id": research_id,
            "snapshot_id": snapshot_id,
            "version": 1,
            "map": {"profession": "QA Engineer", "nodes": []},
        },
    )
    assert bad.status_code == 422


def test_map_requires_existing_snapshot(client):
    # Внешний ключ: сохранение карты для несуществующего снимка -> 500/ошибка.
    create = client.post(
        "/api/researches",
        json={"profession": "DevOps", "level": "Middle"},
    )
    research_id = create.json()["research_id"]

    resp = client.post(
        "/api/maps",
        json={
            "research_id": research_id,
            "snapshot_id": "snapshot-does-not-exist",
            "version": 1,
            "map": {
                "profession": "DevOps",
                "nodes": [{"id": "n1", "kind": "profession", "title": "DevOps"}],
            },
        },
    )
    assert resp.status_code >= 400
