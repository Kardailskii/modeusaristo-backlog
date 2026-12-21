import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from database import db_manager as db
from backend.facts_builder import build_facts
from backend.agent_shaping import normalize_persona_draft
from Boyscout.server import app
from run_mvp1 import prepare_data, PROFESSION
from synthesizer import main as synth


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(synth, "MAP_PATH", tmp_path / "map.json")
    monkeypatch.setattr(synth, "MAP_ROOT", tmp_path / "maps")
    with TestClient(app) as api:
        yield api


def new_research(client):
    return client.post("/api/researches", json={"profession": PROFESSION}).json()["research_id"]


def test_reuse_scout_snapshot(client):
    snapshot = prepare_data()
    for _ in range(2):
        rid = new_research(client)
        result = client.post(f"/api/researches/{rid}/snapshots", json={})
        assert result.json()["snapshot_id"] == snapshot["snapshot_id"]
        facts = build_facts(PROFESSION, rid, snapshot["snapshot_id"])["facts"]
        assert {f["evidence_ids"][0] for f in facts} == {s["source_id"] for s in snapshot["sources"]}
    assert not build_facts(PROFESSION, rid, "missing")["facts"]


def test_reject_broken_map(client):
    rid = new_research(client)
    ids = client.post(f"/api/researches/{rid}/snapshots", json={}).json()
    node = {"id": "p", "kind": "profession", "title": PROFESSION, "parent_id": "p"}
    result = client.post("/api/maps", json={**ids, "map": {"nodes": [node], "profession": PROFESSION}})
    assert result.status_code == 422


def test_persona_workflow():
    draft = normalize_persona_draft({"role": "Developer", "main_tasks": ["API"], "evidence_ids": ["v1"]})
    assert draft.functions == ["API"] and draft.evidence_ids == ["v1"]


def test_common_format_and_invalid_links(client):
    packet = json.loads((Path(__file__).parents[2] / "activity-zun.json").read_text(encoding="utf-8"))
    api = TestClient(synth.app)
    response = api.post("/compose", json=packet)
    assert response.status_code == 200 and len(response.json()["zun_items"]) == 3
    packet["action_zun_links"][0]["action_id"] = "missing-action"
    invalid = api.post("/compose", json=packet)
    assert invalid.status_code == 422 and "missing-action" in invalid.text
    invalid = api.post("/compose", json={"profession": PROFESSION, "scout": {"profession": 123}, "transcript": []})
    assert invalid.status_code == 422
