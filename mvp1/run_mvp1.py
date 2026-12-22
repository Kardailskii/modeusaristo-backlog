"""Local assembly of the three submissions. Run in a separate working directory."""
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
import json
import os
import argparse
import socket
import subprocess
import sys
import time

import requests

ROOT = Path(__file__).resolve().parent
PROFESSION = "Python Developer"
BACKEND = "http://127.0.0.1:8000"
SYNTH = "http://127.0.0.1:8001"


def prepare_data():
    from Boyscout.BoyScout_AI import build_knowledge, corpus_audit, prepare_corpus
    from Boyscout.corpus import read_snapshot, save_payload_snapshots
    from database import db_manager as db

    db.init_db()
    previous = read_snapshot(db.DB_PATH, PROFESSION)
    if previous:
        return previous

    def rows(name, key):
        data = json.loads((ROOT / "Boyscout/data" / name).read_text(encoding="utf-8"))
        return [r for r in data[key] if r.get("profession") == PROFESSION]

    raw_v = rows("trudvsem_2026-11-21.json", "vacancies")
    raw_d = rows("forums_habr_2026-11-21.json", "forum_discussions")
    vacancies, discussions, rejected = prepare_corpus(raw_v, raw_d)
    if not vacancies:
        raise RuntimeError("В архиве отсутствуют допущенные вакансии Python Developer")
    payload = {
        "schema_version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "vacancies": vacancies,
        "forum_discussions": discussions,
        "knowledge_bases": [build_knowledge(PROFESSION, vacancies, discussions)],
        "scout_audit": corpus_audit(raw_v, raw_d, rejected),
    }
    db.import_boyscout_payload(payload)
    with closing(db.get_connection()) as connection, connection:
        snapshot, = save_payload_snapshots(connection, payload)
    return snapshot


def replay(snapshot):
    """Link one archived Scout snapshot to the Backend for a labelled mock replay."""
    from database import db_manager as db

    snapshot_id = snapshot["snapshot_id"]
    research_id = "replay-" + snapshot_id
    if not db.get_research(research_id):
        db.create_research(PROFESSION, "Junior", research_id)
    if not db.get_snapshot(research_id, snapshot_id):
        db.create_snapshot(research_id, snapshot_id, snapshot)
    versions = db.list_maps(research_id)
    version = max((item["version"] for item in versions), default=0) + 1
    reference = {"research_id": research_id, "snapshot_id": snapshot_id, "version": version}
    response = requests.get(BACKEND + "/scout/corpus", params={
        "profession": PROFESSION, "snapshot_id": snapshot_id,
    }, timeout=10)
    response.raise_for_status()
    records = response.json()["sources"]
    # Synthesizer currently expects id and a list of responsibilities.
    vacancies = []
    discussions = []
    for row in records:
        entry = {**row, "id": row["source_id"]}
        if row["source_type"] == "vacancy":
            duties = row.get("responsibilities")
            if isinstance(duties, str):
                entry["responsibilities"] = [duties] if duties.strip() else []
            vacancies.append(entry)
        else:
            discussions.append(entry)
    transcript = json.loads((ROOT / "synthesizer/data/transcript.json").read_text(encoding="utf-8"))
    packet = {
        **reference, "profession": PROFESSION, "transcript": transcript,
        "scout": {"profession": PROFESSION, "vacancies": vacancies,
                  "forum_discussions": discussions, "knowledge_base": snapshot["knowledge_base"],
                  "data_mode": "mock"},
    }
    response = requests.post(BACKEND + "/api/ai/compose", json=packet, timeout=30)
    response.raise_for_status()
    result = response.json()
    if result.get("data_mode") != "mock" or result.get("snapshot_id") != snapshot_id:
        raise RuntimeError("При сборке потеряна маркировка учебной карты или её снимок")
    saved = requests.post(BACKEND + "/api/maps", json={**reference, "map": result}, timeout=10)
    saved.raise_for_status()
    map_id = saved.json()["map_id"]
    reopened = requests.get(BACKEND + "/api/maps/" + map_id, timeout=10)
    reopened.raise_for_status()
    if reopened.json()["map"] != result:
        raise RuntimeError("Повторное чтение карты дало другой результат")
    return {**reference, "map_id": map_id, "map": result}


def wait_ready(process, url):
    for _ in range(150):
        if process.poll() is not None:
            raise RuntimeError(f"Сервис завершился до запуска {url}")
        try:
            if requests.get(url, timeout=1).ok:
                return
        except requests.ConnectionError:
            pass
        time.sleep(0.2)
    raise RuntimeError(f"Сервис не отвечает {url}")


@contextmanager
def servers(with_ui=False):
    os.environ.setdefault("MODEUS_AGENTS","local")
    commands = [
        (8000, "/", ["uvicorn", "frontend.server:app", "--port", "8000", "--log-level", "warning"]),
        (8001, "/health", ["uvicorn", "synthesizer.main:app", "--port", "8001", "--log-level", "warning"]),
    ]
    if with_ui:
        commands.append((8501, "/_stcore/health", [
            "streamlit", "run", "frontend/app.py", "--server.address=127.0.0.1",
            "--server.port=8501", "--server.headless=true", "--browser.gatherUsageStats=false",
        ]))
    busy = []
    for port, _, _ in commands:
        with socket.socket() as sock:
            sock.settimeout(0.25)
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                busy.append(port)
    if busy:
        existing = []
        for port in (8000, 8001):
            if port not in busy:
                continue
            try:
                data = requests.get(f"http://127.0.0.1:{port}/health", timeout=1.5).json()
                if isinstance(data, dict) and data.get("service") in ("backend", "synthesizer"):
                    existing.append(port)
            except Exception:
                pass
        if existing:
            raise RuntimeError(
                "Сборка уже запущена: http://127.0.0.1:8000/blueprint "
                "(API http://127.0.0.1:8000/docs, Synthesizer http://127.0.0.1:8001/docs). "
                "Откройте её в браузере или остановите старый запуск: Ctrl+C в его окне. "
                "Если он запущен в фоне (PowerShell): "
                "Get-NetTCPConnection -LocalPort 8000 -State Listen | Select-Object OwningProcess; "
                "Stop-Process -Id <PID> -Force"
            )
        ports = ", ".join(str(port) for port in busy)
        raise RuntimeError(
            f"Для сборки нужен свободный порт: {ports} (занят другим процессом). "
            f"Освободите его в PowerShell: Get-NetTCPConnection -LocalPort {busy[0]} -State Listen | "
            "Select-Object OwningProcess; Stop-Process -Id <PID> -Force (или taskkill /PID <PID> /T /F)."
        )
    processes = []
    try:
        for port, route, args in commands:
            process = subprocess.Popen(
                [sys.executable, "-X", "utf8", "-m", *args], cwd=ROOT,
                env={**os.environ, "PYTHONIOENCODING": "utf-8"},
            )
            processes.append(process)
            wait_ready(process, f"http://127.0.0.1:{port}{route}")
        yield processes
    finally:
        for process in reversed(processes):
            if process.poll() is None:
                if sys.platform == "win32":
                    # The Windows venv launcher starts a separate Python process.
                    subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                                   stdout=subprocess.DEVNULL, check=False)
                else:
                    process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--replay", action="store_true", help="Собрать учебную карту по тестовым репликам")
    options = parser.parse_args()
    if "MODEUS_AGENTS" not in os.environ:
        # Интерактивный запуск: реальные LLM-агенты через Ollama, если она доступна.
        try:
            from backend import ollama_agents
            os.environ["MODEUS_AGENTS"] = "ollama" if ollama_agents.available() else "local"
        except Exception:
            os.environ["MODEUS_AGENTS"] = "local"
    snapshot = prepare_data()
    print("Снимок Scout", snapshot["snapshot_id"], "источников", len(snapshot["sources"]), flush=True)
    try:
        with servers(with_ui=True) as services:
            if options.replay:
                artifact = replay(snapshot)
                print("Учебная карта (mock)", BACKEND + "/api/maps/" + artifact["map_id"], flush=True)
                print("Markdown последней сборки", SYNTH + "/export/markdown", flush=True)
            print("Blueprint http://127.0.0.1:8000/blueprint | Streamlit http://127.0.0.1:8501 | API http://127.0.0.1:8000/docs | Synthesizer http://127.0.0.1:8001/docs", flush=True)
            mode = os.environ["MODEUS_AGENTS"]
            detail = ""
            if mode in ("ollama", "auto"):
                try:
                    from backend import ollama_agents
                    detail = f" (модель {ollama_agents.model_name()}, Ollama {'доступна' if ollama_agents.available() else 'НЕДОСТУПНА'})"
                except Exception:
                    pass
            print("Режим агентов: " + mode + detail + ". Доступен ручной ввод. Для остановки нажмите Ctrl+C.", flush=True)
            try:
                while all(service.poll() is None for service in services):
                    time.sleep(1)
            except KeyboardInterrupt:
                pass
    except RuntimeError as error:
        print("Не удалось запустить сборку:", error, flush=True)
        raise SystemExit(1)
