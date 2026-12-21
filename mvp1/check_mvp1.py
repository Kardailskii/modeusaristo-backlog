"""Reproduce the local integration checks without touching an existing database."""
import json
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

import requests

from run_mvp1 import BACKEND, PROFESSION, ROOT, SYNTH, prepare_data, servers


def read_json(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def successful(response):
    response.raise_for_status()
    return response.json()


def check_streamlit():
    # Keep the frontend's local database.py separate from the Backend package.
    sys.path.insert(0, str(ROOT / "frontend"))
    from streamlit.testing.v1 import AppTest

    ui = AppTest.from_file(str(ROOT / "frontend/app.py"), default_timeout=20).run()
    if ui.exception:
        raise RuntimeError(ui.exception[0].message)
    ui.selectbox[0].select(PROFESSION).run()
    ui.button(key="load_profession_data").click().run()
    if ui.exception:
        raise RuntimeError(ui.exception[0].message)
    print(json.dumps({
        "profession": ui.selectbox[0].value,
        "subheaders": [item.value for item in ui.subheader],
        "errors": [item.value for item in ui.error],
        "vacancy_count": [item.value for item in ui.markdown if "Найдено вакансий" in item.value],
    }, ensure_ascii=False))


def check_assembly(output):
    from backend.agent_shaping import normalize_persona_draft
    from backend.facts_builder import build_facts

    snapshot = prepare_data()
    measures = {"snapshot_reopened": prepare_data() == snapshot}
    profile = {"profession": PROFESSION}
    with servers(with_ui=True):
        ui = subprocess.check_output(
            [sys.executable, "-X", "utf8", __file__, "--ui"], cwd=ROOT, encoding="utf-8"
        )
        measures["streamlit"] = json.loads(ui.strip().splitlines()[-1])
        corpus = successful(requests.get(BACKEND + "/scout/corpus", params=profile, timeout=5))
        measures["scout_sources"] = len(corpus["sources"])
        measures["rejected"] = len(snapshot["diagnostics"])
        source = corpus["sources"][0]
        reference = {key: source[key] for key in ("snapshot_id", "source_id", "source_version")}
        source_url = BACKEND + "/scout/corpus/source"
        params = {**profile, **reference}
        found = successful(requests.get(source_url, params=params, timeout=5))
        measures["source_reopened"] = found["text"] == source["text"] and found["url"] == source["url"]
        measures["wrong_version_http"] = requests.get(
            source_url, params={**params, "source_version": "missing"}, timeout=5
        ).status_code
        measures["unknown_source_http"] = requests.get(
            source_url, params={**params, "source_id": "missing"}, timeout=5
        ).status_code

        def post(path, body):
            return requests.post(BACKEND + path, json=body, timeout=15)

        rid = successful(post("/api/researches", profile))["research_id"]
        path = f"/api/researches/{rid}/snapshots"
        measures["scout_id_in_research_http"] = requests.get(
            BACKEND + path + "/" + corpus["snapshot_id"], timeout=5
        ).status_code
        sid = successful(post(path, {}))["snapshot_id"]
        measures["same_snapshot_id"] = sid == corpus["snapshot_id"]
        facts = build_facts(PROFESSION, rid, "missing-snapshot")["facts"]
        measures["facts_on_missing_snapshot"] = len(facts)
        measures["persona_from_workflow_shape"] = normalize_persona_draft({
            "role": PROFESSION, "main_tasks": ["Разрабатывать API"],
            "evidence_ids": [source["source_id"]], "mode": "synthetic",
        }).model_dump()
        with socket.socket() as sock:
            sock.settimeout(1)
            # Only exercise the offline failure path. Never post to an existing workflow.
            if sock.connect_ex(("127.0.0.1", 5678)) != 0:
                measures["persona_without_n8n_http"] = post("/api/ai/persona", profile).status_code

        common = read_json("activity-zun.json")
        measures["common_example_direct_http"] = requests.post(
            SYNTH + "/compose", json=common, timeout=5
        ).status_code
        # A supplied mock transcript tests transport only. It cannot certify an interview.
        transcript = read_json("synthesizer/data/transcript.json")
        body = {
            **profile, "research_id": rid, "snapshot_id": sid, "version": 1,
            "transcript": transcript, "scout": {
                **profile, "vacancies": corpus["sources"], "forum_discussions": [],
                "knowledge_base": snapshot["knowledge_base"], "snapshot_id": corpus["snapshot_id"],
            },
        }
        result = successful(post("/api/ai/compose", body))
        actions = [n for n in result["nodes"] if n["kind"] == "action"]
        known = {row["source_id"] for row in corpus["sources"]}
        measures["mock_control"] = {
            "data_mode": result["data_mode"],
            "node_kinds": sorted({n["kind"] for n in result["nodes"]}),
            "actions": len(actions),
            "actions_with_scout_source": sum(
                bool(known.intersection(a["evidence"]["evidence_source_ids"])) for a in actions
            ),
        }
        # Attach the example links to an existing control action before testing transport.
        if actions:
            trial = post("/api/ai/compose", {
                **body, "version": 2, "zun_items": common["zun_items"],
                "action_zun_links": [{**link, "action_id": actions[0]["id"]}
                                     for link in common["action_zun_links"]],
            })
            data = successful(trial)
            measures["zun_transport"] = {
                "submitted": len(common["zun_items"]),
                "returned_zun_items": len(data.get("zun_items", [])),
                "returned_zun_links": len(data.get("action_zun_links", [])),
            }
        markdown = successful(requests.get(SYNTH + "/export/markdown", timeout=5))
        measures["markdown_has_zun"] = all(z["description"] in markdown for z in common["zun_items"])
        measures["maps_after_compose"] = len(successful(requests.get(
            BACKEND + "/api/maps", params={"research_id": rid}, timeout=5
        )))
        envelope = {"research_id": rid, "snapshot_id": sid, "version": 1}
        saved = successful(post("/api/maps", {**envelope, "map": result}))
        map_url = BACKEND + "/api/maps/" + saved["map_id"]
        measures["explicit_save_reopens"] = successful(requests.get(map_url, timeout=5))["map"] == result
        measures["map_with_scout_id_http"] = post("/api/maps", {
            **envelope, "version": 2, "snapshot_id": corpus["snapshot_id"], "map": result,
        }).status_code
        broken = {**profile, "nodes": [{"id": "n1", "parent_id": "n1"}]}
        measures["cyclic_map_http"] = post("/api/maps", {
            **envelope, "version": 3, "map": broken,
        }).status_code
        measures["invalid_profession_http"] = post("/api/ai/compose", {
            **body, "version": 4, "scout": {**body["scout"], "profession": 123},
        }).status_code
        measures["absent_snapshot_compose_http"] = post("/api/ai/compose", {
            **body, "version": 5, "snapshot_id": "missing-snapshot",
        }).status_code
        # The local adapter is evaluated separately from the original HTTP contracts.
        from run_mvp1 import replay
        artifact = replay(snapshot)
        exported = successful(requests.get(SYNTH + "/export/markdown", timeout=5))
        if artifact["research_id"] not in exported or artifact["snapshot_id"] not in exported:
            raise RuntimeError("Экспорт относится к другому исследованию или снимку")
        measures["local_replay"] = {
            "map_id": artifact["map_id"], "snapshot_id": artifact["snapshot_id"],
            "research_id": artifact["research_id"], "mode": artifact["map"]["data_mode"],
            "sources_referenced": len(known.intersection(artifact["map"]["available_source_ids"])),
            "verified_action_links": sum(
                bool(known.intersection(node["evidence"]["evidence_source_ids"]))
                for node in artifact["map"]["nodes"] if node["kind"] == "action"
            ),
        }
    with servers():
        measures["map_after_restart"] = successful(requests.get(map_url, timeout=5))["map"] == result
        measures["source_after_restart"] = successful(requests.get(
            source_url, params=params, timeout=5
        ))["text"] == source["text"]
        replay_map = successful(requests.get(
            BACKEND + "/api/maps/" + artifact["map_id"], timeout=5
        ))
        measures["local_replay"]["same_scout_id_after_restart"] = (
            replay_map["snapshot_id"] == replay_map["map"]["snapshot_id"] == corpus["snapshot_id"]
        )
    if output:
        output.mkdir(exist_ok=True)
        for name, data in [("control-map.json", artifact["map"]), ("checks.json", measures)]:
            (output / name).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        (output / "control-map.md").write_text(
            "> Учебный прогон с тестовыми репликами. Для приёмки нужно провести интервью.\n\n"
            + exported, encoding="utf-8"
        )
    print(json.dumps(measures, indent=2, ensure_ascii=False))


def isolated_check():
    with tempfile.TemporaryDirectory(prefix="modeus-check-") as tmp:
        temp = Path(tmp) / "assembly"
        shutil.copytree(ROOT, temp, ignore=shutil.ignore_patterns(
            "*.db", "*.db-*", "*.sqlite*", ".env", ".venv", "venv", ".git", "__pycache__",
            "map.json", "maps", "snapshots", "smart_update_status.json", ".pytest_cache", "results",
        ))
        command = [sys.executable, "-X", "utf8", "check_mvp1.py", "--isolated"]
        if sys.argv[1:] == ["--export"]:
            command.append(str(ROOT / "results"))
        subprocess.run(command, cwd=temp, check=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--ui"]:
        check_streamlit()
    elif sys.argv[1:2] == ["--isolated"]:
        check_assembly(Path(sys.argv[2]) if len(sys.argv) > 2 else None)
    else:
        isolated_check()
