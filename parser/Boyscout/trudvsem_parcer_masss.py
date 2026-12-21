"""Массовый режим с продолжением от первой незавершённой страницы."""
import json
import os
from datetime import datetime, timezone

import requests

if __package__:
    from . import trudvsem_parser as shared
else:
    import trudvsem_parser as shared

# Сохраняем публичные точки входа старого модуля.
search_vacancies = shared.search_vacancies
collect_profession = shared.collect_profession
fetch_vacancies = shared.fetch_vacancies
normalize_vacancy = shared.normalize_vacancy
is_relevant_vacancy = shared.is_relevant_vacancy
extract_skills = shared.extract_skills
clean = shared.clean
save_to_json = shared.save_to_json
professions = shared.professions
DATA_DIR = shared.DATA_DIR
PAGE_SIZE = shared.PAGE_SIZE
MAX_PAGES = 1000
MAX_TOTAL_VACANCIES = 100000

CHECKPOINT_DIR = DATA_DIR / 'checkpoints'
CHECKPOINT_ITEMS = CHECKPOINT_DIR / 'vacancies_progress.jsonl'
CHECKPOINT_STATE = CHECKPOINT_DIR / 'collection_state.json'
FAILED_PAGES = CHECKPOINT_DIR / 'failed_pages.jsonl'


def save_collection_json(vacancies, completed):
    save_to_json({
        "source": "trudvsem", "collected_at": datetime.now(timezone.utc).isoformat(),
        "professions": list(professions), "total": len(vacancies), "vacancies": vacancies,
        "collection_complete": completed, "collection_status": "completed" if completed else "partial",
    })


def _load_progress():
    state = {
        "version": 2, "query_index": 0, "page": 0, "bytes": 0,
        "queries": [[name, q] for name, queries in professions.items() for q in queries],
        "limit": MAX_TOTAL_VACANCIES, "page_size": PAGE_SIZE, "max_pages": MAX_PAGES,
    }
    collected = {}
    CHECKPOINT_DIR.mkdir(parents=True, exist_ok=True)
    if not CHECKPOINT_STATE.exists():
        if CHECKPOINT_ITEMS.exists() and CHECKPOINT_ITEMS.stat().st_size:
            raise RuntimeError("У файла вакансий отсутствует указатель прогресса")
        CHECKPOINT_ITEMS.touch()
        shared.atomic_json(CHECKPOINT_STATE, state)
        return collected, state
    loaded = json.loads(CHECKPOINT_STATE.read_text(encoding="utf-8"))
    for field in ("version", "queries", "limit", "page_size", "max_pages"):
        if loaded.get(field) != state[field]:
            raise ValueError("Другие параметры или версия. Перенесите data/checkpoints в резервную папку.")
    # После сбоя между записью JSONL и контрольной точки не учитываем незавершённый хвост.
    size = loaded["bytes"]
    if not 0 <= size <= CHECKPOINT_ITEMS.stat().st_size:
        raise RuntimeError("Файл прогресса повреждён")
    with CHECKPOINT_ITEMS.open("r+b") as stream:
        while stream.tell() < size:
            row = json.loads(stream.readline())
            collected[f"{row['source']}:{row['id']}"] = row
        if stream.tell() != size:
            raise RuntimeError("Нарушена граница записи в файле прогресса")
        stream.truncate(size)
    return collected, loaded


def collect_massive():
    collected, state = _load_progress()
    with requests.Session() as session, CHECKPOINT_ITEMS.open("ab") as stream:
        for index in range(state["query_index"], len(state["queries"])):
            profession, query = state["queries"][index]
            try:
                pages = shared.iter_pages(
                    session, profession, query, collected, start=state["page"],
                    max_pages=MAX_PAGES, page_size=PAGE_SIZE, limit=MAX_TOTAL_VACANCIES,
                    raw_dir=DATA_DIR / "raw" / "mass" / str(index),
                )
                for page, added in pages:
                    for vacancy in added:
                        stream.write((json.dumps(vacancy, ensure_ascii=False) + "\n").encode())
                    stream.flush()
                    os.fsync(stream.fileno())
                    state.update(page=page + 1, bytes=stream.tell())
                    shared.atomic_json(CHECKPOINT_STATE, state)
                    print(f"{query}, offset={page}, новых {len(added)}, всего {len(collected)}")
                    if len(collected) >= MAX_TOTAL_VACANCIES:
                        return list(collected.values()), True
            except shared.PageError as exc:
                with FAILED_PAGES.open("a", encoding="utf-8") as file:
                    record = {
                        "profession": profession, "query": query, "page": state["page"] + 1,
                        **exc.params, "url": exc.url, "reason": str(exc),
                        "recorded_at": datetime.now(timezone.utc).isoformat(),
                    }
                    file.write(json.dumps(record, ensure_ascii=False) + "\n")
                print(exc)
                return list(collected.values()), False
            state.update(query_index=index + 1, page=0)
            shared.atomic_json(CHECKPOINT_STATE, state)
    return list(collected.values()), True


def main():
    print('=' * 50)
    print('MODEUSARISTO — SCOUT')
    print('Массовый сбор вакансий «Работы России»')
    print('=' * 50)
    print(f'Максимум вакансий: {MAX_TOTAL_VACANCIES:,}')
    print(f'Максимум страниц на запрос: {MAX_PAGES}')
    all_vacancies, completed = collect_massive()
    print(f'\nВсего уникальных вакансий: {len(all_vacancies)}')
    save_collection_json(all_vacancies, completed)
    if completed:
        CHECKPOINT_STATE.unlink(missing_ok=True)
        CHECKPOINT_ITEMS.unlink(missing_ok=True)
        print('Сбор завершён. Прогресс очищен.')
    else:
        raise SystemExit('Сбор прерван. Повторный запуск продолжит сбор.')
if __name__ == '__main__':
    main()
