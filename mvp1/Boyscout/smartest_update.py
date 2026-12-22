import json
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import BackgroundTasks, HTTPException

from Boyscout.corpus import read_snapshot, save_payload_snapshots, save_rejected_inputs
from Boyscout.trudvsem_parser import atomic_json, canonical_profession

STATUS_FILE = Path(__file__).resolve().parent / "data" / "smart_update_status.json"
MAX_AGE = timedelta(hours=24)
VACANCY_LIMIT = 100
VACANCY_MAX_PAGES = 3
HABR_LIMIT = 25
MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:3b-instruct")

_LOCK = threading.RLock()
_RUNNING = set()
_ERRORS = {}


def _log(*parts):
    """Печать, которая не должна ронять фоновый сбор из-за кодировки консоли."""
    try:
        print(*parts, flush=True)
    except UnicodeEncodeError:
        print(*(str(part).encode("ascii", "replace").decode("ascii") for part in parts), flush=True)


def _read_status():
    if not STATUS_FILE.exists():
        return {}
    try:
        with STATUS_FILE.open("r", encoding="utf-8") as file:
            result = json.load(file)
        return result if isinstance(result, dict) else {}
    except (OSError, ValueError):
        return {}


def _last_update(profession):
    record = _read_status().get(profession, {})
    raw = record.get("updated_at") if isinstance(record, dict) else None
    if not raw:
        return None
    try:
        moment = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        return moment.astimezone(timezone.utc)
    except (ValueError, TypeError):
        return None


def _folder(profession):
    safe = "".join("_" if ch in '<>:"/\\|?*' else ch for ch in str(profession)).strip(" .") or "profession"
    return STATUS_FILE.parent / "snapshots" / safe


def _get_data(profession):
    from database.db_manager import DB_PATH, init_db

    if not DB_PATH.exists():
        init_db()
    snapshot = read_snapshot(DB_PATH, profession)
    records = snapshot["sources"] if snapshot else []
    return {
        "vacancies": [record for record in records if record["source_type"] == "vacancy"][:10],
        "forum_discussions": [record for record in records if record["source_type"] == "discussion"][:20],
        "knowledge_base": snapshot["knowledge_base"] if snapshot else None,
        "snapshot_id": snapshot["snapshot_id"] if snapshot else None,
        "captured_at": snapshot["captured_at"] if snapshot else None,
    }


def _perform_refresh(profession):
    profession = canonical_profession(profession)
    try:
        from Boyscout import forum_parcer, trudvsem_parser
        from Boyscout.BoyScout_AI import (
            prepare_corpus, corpus_audit, build_knowledge, ollama_summary,
        )
        from database.db_manager import DB_PATH, get_connection, init_db, import_boyscout_payload
    except ImportError as exc:
        raise RuntimeError(f"Ошибка импорта Smart Update: {exc}") from exc

    folder = _folder(profession)
    raw = folder / "raw"
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = {
            "trudvsem": pool.submit(trudvsem_parser.search_vacancies, profession,
                                    limit=VACANCY_LIMIT, max_pages=VACANCY_MAX_PAGES,
                                    raw_dir=raw / "trudvsem"),
            "habr_qna": pool.submit(forum_parcer.collect_profession, profession,
                                    forum_parcer.PROFESSIONS[profession], raw_dir=raw / "habr",
                                    limit=HABR_LIMIT),
        }
        results = {}
        errors = []
        source_errors = {}
        for source, job in jobs.items():
            try:
                results[source] = job.result()
                if not results[source]:
                    raise RuntimeError("пустая выдача")
            except Exception as exc:
                reason = str(exc)
                if reason == "пустая выдача":
                    message = f"{source} — пустая выдача"
                else:
                    message = f"{source} — {type(exc).__name__}: {reason}"
                if source == "trudvsem":
                    # Внешний API может быть недоступен из сети: используем
                    # вакансии из последнего сохранённого снимка (сборка
                    # продолжится, Habr при этом собирается заново).
                    snapshot = read_snapshot(DB_PATH, profession)
                    cached = [
                        record for record in (snapshot["sources"] if snapshot else [])
                        if record.get("source_type") == "vacancy"
                    ]
                    if cached:
                        results[source] = cached
                        source_errors[source] = message
                        _log(
                            "Smart Update: trudvsem недоступен, взяты вакансии "
                            "из прошлого снимка: " + message
                        )
                        continue
                    # Новая профессия или первый сбор без кэша: продолжаем с тем,
                    # что доступно (Habr), и сохраняем причину в source_errors.
                    results[source] = []
                    source_errors[source] = message
                    _log("Smart Update: trudvsem недоступен, сбор продолжается без вакансий: " + message)
                    continue
                errors.append(message)
        if errors:
            raise RuntimeError(" | ".join(errors))

    atomic_json(folder / "adapters.json", results)
    raw_vacancies = results["trudvsem"]
    raw_discussions = results["habr_qna"]

    vacancies, discussions, diagnostics = prepare_corpus(raw_vacancies, raw_discussions)
    audit = corpus_audit(raw_vacancies, raw_discussions, diagnostics)
    if source_errors:
        audit["source_errors"] = source_errors
    init_db()
    if (not vacancies and not source_errors.get("trudvsem")) or not discussions:
        with closing(get_connection()) as connection, connection:
            save_rejected_inputs(connection, profession, audit)
        source = "trudvsem" if not vacancies else "habr_qna"
        raise RuntimeError(f"{source} — нет данных после нормализации")

    if any(row["partial"] for row in discussions):
        snapshot = read_snapshot(DB_PATH, profession)
        old = {row["source_id"]: row for row in snapshot["sources"]
               if row["source_type"] == "discussion"} if snapshot else {}
        for row in discussions:
            previous = old.get(row["source_id"])
            if not row["partial"] or not previous or previous["source"] != row["source"]:
                continue
            existing = {a.get("id") for a in row["answers"]}
            for answer in previous["answers"] or []:
                if answer.get("id") and answer["id"] not in existing:
                    row["answers"].append({**answer, "cached": True})

    knowledge = build_knowledge(profession, vacancies, discussions)
    if not isinstance(knowledge, dict):
        raise RuntimeError("build_knowledge не вернула словарь")

    analysis = ollama_summary(knowledge, MODEL)
    if not isinstance(analysis, dict):
        raise RuntimeError("Qwen не завершила анализ; предыдущая база сохранена")
    knowledge["ai_analysis"] = analysis
    if source_errors:
        knowledge["source_errors"] = dict(source_errors)

    payload = {
        "schema_version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "vacancies": vacancies,
        "forum_discussions": discussions,
        "knowledge_bases": [knowledge],
    }

    import_boyscout_payload(payload)
    with closing(get_connection()) as connection, connection:
        save_payload_snapshots(connection, {**payload, "scout_audit": audit})
    try:
        atomic_json(folder / "normalized.json", payload)
    except OSError as exc:
        _log(f"SQLite обновлена. Не удалось сохранить метаданные доступности: {exc}")
    return len(vacancies), len(discussions)


def _refresh_worker(profession):
    try:
        vacancy_count, discussion_count = _perform_refresh(profession)
        with _LOCK:
            state = _read_status()
            state[profession] = {
                "updated_at": datetime.now(timezone.utc).isoformat(),
                "vacancies_received": vacancy_count,
                "discussions_received": discussion_count,
            }
            atomic_json(STATUS_FILE, state)
            _ERRORS.pop(profession, None)
    except Exception as exc:
        with _LOCK:
            _ERRORS[profession] = str(exc)
        _log(f"Smart Update: не удалось обновить {profession}: {exc}")
    finally:
        with _LOCK:
            _RUNNING.discard(profession)


def maybe_schedule_refresh(profession, background_tasks: BackgroundTasks, force=False):
    profession = canonical_profession(profession)
    with _LOCK:
        last = _last_update(profession)
        stale = last is None or datetime.now(timezone.utc) - last >= MAX_AGE
        if profession in _RUNNING:
            return "processing", last
        if not force and not stale and profession not in _ERRORS:
            return "fresh", last
        _ERRORS.pop(profession, None)
        _RUNNING.add(profession)
        background_tasks.add_task(_refresh_worker, profession)
        return "scheduled", last


def research_for_site(profession, background_tasks: BackgroundTasks, force=False):
    try:
        profession = canonical_profession(profession)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    try:
        data = _get_data(profession)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Ошибка чтения SQLite: {exc}") from exc

    previous_error = _ERRORS.get(profession)
    state, last = maybe_schedule_refresh(
        profession, background_tasks, force=force or data["snapshot_id"] is None
    )
    return {
        "profession": profession,
        **data,
        "data_mode": "cached" if data["knowledge_base"] else "loading",
        "refresh_status": state,
        "updated_at": last.isoformat() if last else None,
        "error": previous_error,
    }


def refresh_status(profession):
    try:
        profession = canonical_profession(profession)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    with _LOCK:
        last = _last_update(profession)
        if profession in _RUNNING:
            state = "processing"
        elif profession in _ERRORS:
            state = "failed"
        elif last is not None:
            state = "completed"
        else:
            state = "not_started"
        return {
            "profession": profession,
            "status": state,
            "updated_at": last.isoformat() if last else None,
            "error": _ERRORS.get(profession),
        }
