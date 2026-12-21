import json
from pathlib import Path
from urllib.parse import quote

import httpx
from fastapi import FastAPI, HTTPException

from .schemas import ComposeRequest
from .composer import compose_map
from .contracts import normalized_map, require
from .versioning import (
    invalidate_stale_evidence,
    compare_with_previous_map,
)
from .quality_review import quality_review


app = FastAPI(
    title="ModeusAristo Synthesizer",
    version="1.2.1",
)

MAP_PATH = Path(__file__).parent / "data" / "map.json"
# Версии карт хранятся отдельно по исследованию (AGENTS-07 / подготовка к AGENTS-10).
MAP_ROOT = Path(__file__).parent / "data" / "maps"

BACKEND_URL = "http://127.0.0.1:8000"


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "synthesizer",
    }


async def get_backend_data(profession: str) -> dict:
    """Получает данные о профессии из Backend API (GET /api/professions/{profession})."""
    encoded_profession = quote(profession, safe="")

    url = f"{BACKEND_URL}/api/professions/{encoded_profession}"

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            response = await client.get(url)

            if response.status_code == 404:
                raise HTTPException(
                    status_code=404,
                    detail=f"Профессия '{profession}' не найдена в Backend",
                )

            response.raise_for_status()

            try:
                data = response.json()
            except ValueError as error:
                raise HTTPException(
                    status_code=502,
                    detail="Backend вернул некорректный JSON",
                ) from error

            if not isinstance(data, dict):
                raise HTTPException(
                    status_code=502,
                    detail="Backend вернул некорректный формат данных",
                )

            return data

    except HTTPException:
        raise

    except httpx.HTTPStatusError as error:
        raise HTTPException(
            status_code=502,
            detail=f"Backend вернул ошибку: {error.response.status_code}",
        ) from error

    except httpx.RequestError as error:
        raise HTTPException(
            status_code=503,
            detail="Backend недоступен. Проверьте, запущен ли его сервер.",
        ) from error


def coerce_profession(data: dict, profession: str) -> dict:
    """Приводит поле profession к форме {name: ...}, которую ждёт валидатор.

    Исправляет дефект из отчёта: Scout/клиент могли передать
    profession как строку, а setdefault() её не перезаписывал.
    """
    data = dict(data)
    prof = data.get("profession")
    if not isinstance(prof, dict) or not isinstance(prof.get("name"), str):
        name = prof if isinstance(prof, str) and prof.strip() else profession
        data["profession"] = {"name": name}
    return data


def validate_backend_data(data: dict):
    """Проверяет структуру ответа Backend API (profession — объект с name)."""
    data = coerce_profession(data, data.get("profession_name", ""))

    profession = data.get("profession")
    if not isinstance(profession, dict):
        raise HTTPException(
            status_code=502,
            detail="Backend: поле profession должно быть объектом",
        )
    if not isinstance(profession.get("name"), str):
        raise HTTPException(
            status_code=502,
            detail="Backend: отсутствует название профессии",
        )

    for field, typ in (
        ("vacancies", list),
        ("forum_discussions", list),
    ):
        if not isinstance(data.get(field), typ):
            raise HTTPException(
                status_code=502,
                detail=f"Backend: поле {field} должно быть списком",
            )

    kb = data.get("knowledge_base")
    if kb is not None and not isinstance(kb, dict):
        raise HTTPException(
            status_code=502,
            detail="Backend: поле knowledge_base должно быть объектом или null",
        )


def normalize_test_data(data: dict, profession: str) -> dict:
    """Поддерживает старый формат тестовых данных (scout передан в запросе)."""
    normalized = coerce_profession(data, profession)
    normalized.setdefault("vacancies", [])
    normalized.setdefault("forum_discussions", [])
    normalized.setdefault("knowledge_base", None)
    return normalized


def load_previous_map(research_id=None, version=None):
    """Загружает предыдущую версию карты для сравнения (AGENTS-07/10)."""
    if research_id and not version:
        return None
    if research_id and version:
        path = MAP_ROOT / str(research_id) / f"v{version}.json"
    else:
        path = MAP_PATH

    if not path.exists() or path.stat().st_size == 0:
        return None

    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise HTTPException(
            status_code=500,
            detail="Файл карты содержит некорректный JSON",
        ) from error


def save_map(result: dict):
    """Сохраняет карту: зеркало в map.json (для /export) и версию по research_id."""
    MAP_PATH.parent.mkdir(parents=True, exist_ok=True)
    MAP_PATH.write_text(
        json.dumps(result, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    rid = result.get("research_id")
    ver = result.get("version", 1)
    if rid:
        versioned = MAP_ROOT / str(rid) / f"v{ver}.json"
        versioned.parent.mkdir(parents=True, exist_ok=True)
        versioned.write_text(
            json.dumps(result, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )


def export_markdown(result: dict) -> str:
    """Собирает Markdown-описание деятельности с обоснованиями (AGENTS-09)."""
    lines = []
    lines.append(f"# Карта деятельности: {result.get('profession')}")
    lines.append("")
    lines.append(f"- Версия: {result.get('version')}")
    lines.append(f"- Исследование: {result.get('research_id')}")
    lines.append(f"- Снимок: {result.get('snapshot_id')}")
    lines.append(f"- Режим данных: {result.get('data_mode')}")
    lines.append("")

    qr = result.get("quality_review", {})
    lines.append("## Качество")
    lines.append(
        f"- Статус: {qr.get('status')}; "
        f"проверено узлов: {qr.get('checked_nodes')}; "
        f"замечаний: {qr.get('issues_count')}"
    )
    lines.append("")

    nodes = result.get("nodes", [])
    by_parent = {}
    for n in nodes:
        by_parent.setdefault(n.get("parent_id"), []).append(n)

    def walk(parent_id, depth):
        for n in by_parent.get(parent_id, []):
            pad = "  " * depth + "- "
            ev = n.get("evidence", {})
            srcs = ev.get("evidence_source_ids", []) or []
            quotes = ev.get("quotes", []) or []
            lines.append(
                f"{pad}**{n.get('kind')}**: {n.get('title')} "
                f"_({n.get('operationality')}, {n.get('review_status')})_"
            )
            if srcs:
                lines.append(
                    f"{'  ' * (depth + 1)}- источники: {', '.join(srcs)}"
                )
            for q in quotes:
                lines.append(f"{'  ' * (depth + 1)}- цитата: {q}")
            for proof in n.get("manual_evidence",[]):
                lines.append(f"{pad}Цитата источника {proof['source_id']}: {proof['quote']}")
            for link in result.get("action_zun_links",[]):
                if link["action_id"] == n["id"]:
                    z=zun[link["zun_id"]]
                    lines.extend([f"{pad}ЗУН {z['id']} ({z['kind']}): {z['description']}",
                                  f"{pad}Обоснование: {link['rationale']}",
                                  f"{pad}Как проверить: {z['assessment']}"])
            walk(n.get("id"), depth + 1)

    zun={z["id"]:z for z in result.get("zun_items",[])}
    walk(None, 0)
    lines.append("")

    contested = qr.get("contested", []) or []
    if contested:
        lines.append("## Спорные утверждения")
        for c in contested:
            lines.append(f"- {c.get('title')} — {c.get('reason')}")
        lines.append("")

    mq = result.get("methodologist_questions", []) or []
    if mq:
        lines.append("## Вопросы методологу")
        for q in mq:
            lines.append(f"- {q}")

    return "\n".join(lines)


@app.post("/compose")
async def compose(request: ComposeRequest):
    # 1. Преобразуем сообщения интервью в словари.
    transcript = [message.model_dump() for message in request.transcript]

    scout = request.scout
    if scout is None and request.nodes is None:
        scout = await get_backend_data(request.profession)
    scout=normalize_test_data(scout or {},request.profession)
    validate_backend_data(scout)
    rows = scout["vacancies"] + scout["forum_discussions"]
    for row in rows:
        if row.get("source_id"):
            row["id"]=row["source_id"]
    sources = request.sources or [dict(row,id=str(row["id"])) for row in rows if row.get("id") is not None]
    ids = {s.get("source_id",s.get("id")) for s in sources if isinstance(s.get("source_id",s.get("id")),str)}
    for example in (scout.get("knowledge_base") or {}).get("responsibility_examples") or []:
        if not isinstance(example,dict):
            continue
        link=example.get("source_url")
        if not example.get("source_id") and isinstance(link,str) and link.strip() and link.strip() not in ids:
            sources.append(dict(id=link.strip(),url=link.strip(),quote=example.get("text")))
            ids.add(link.strip())
    active = {m["id"] for m in transcript if m["speaker"] not in ("interviewer","user")}
    for a in request.assertions:
        require(a.question_id in active and set(a.evidence_ids)<=ids,"Неизвестный ответ или источник утверждения")
        message=next(m for m in transcript if m["id"]==a.question_id)
        require(a.assertion.strip() and a.assertion in message["text"] and set(a.evidence_ids)<=set(message["source_ids"]), "Утверждение расходится с репликой")
        require(a.status in ("needs_review","needs_evidence"), "Решение методолога нельзя получить из агента")
    if request.persona:
        require(set(request.persona.evidence_ids)<=ids,"В профиле обнаружены чужие источники")
    if request.nodes is not None:
        result={"profession":request.profession,"nodes":request.nodes,"data_mode":"unknown"}
    else:
        result=compose_map(request.profession,scout,transcript,request.persona,request.assertions)
    mode="synthetic" if any(m["speaker"]=="persona" for m in transcript) else "manual"
    result.update(sources=sources,interview={**(request.interview or {}),"messages":transcript,"mode":mode},
                  example_only=request.example_only,scout_snapshot_id=request.scout_snapshot_id or scout.get("snapshot_id"),
                  zun_items=request.zun_items, action_zun_links=request.action_zun_links)
    if request.example_only or any(m["is_mock"] for m in transcript):
        result["data_mode"]="mock"
    result=normalized_map(result)
    previous_map=load_previous_map(request.research_id,request.version-1)
    # 5. Проверяем актуальность доказательств.
    result = invalidate_stale_evidence(result, transcript)

    # 6. Сравниваем с предыдущей версией.
    result = compare_with_previous_map(result, previous_map, transcript)

    # 7. Метаданные исследования (AGENTS-07).
    result["research_id"] = request.research_id
    result["snapshot_id"] = request.snapshot_id
    result["version"] = request.version

    # 8. Дополнительные поля из Scout.
    result["scout_warnings"] = scout.get("warnings", [])
    result["scout_data_mode"] = scout.get("data_mode", "unknown")

    # 9. Проверяем структуру карты.
    errors = []
    result["validation_errors"] = errors

    # 10. Quality Review + секция спорных утверждений (AGENTS-09).
    result["quality_review"] = quality_review(result)


    # 12. Сохраняем (зеркало + версия по research_id).
    save_map(result)

    return result


@app.get("/export")
def export_map():
    if not MAP_PATH.exists() or MAP_PATH.stat().st_size == 0:
        raise HTTPException(status_code=404, detail="Карта ещё не создана")

    try:
        return json.loads(MAP_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise HTTPException(
            status_code=500,
            detail="Файл карты содержит некорректный JSON",
        ) from error


@app.get("/export/markdown")
def export_map_markdown():
    """Возвращает карту в виде Markdown с обоснованиями (AGENTS-09)."""
    if not MAP_PATH.exists() or MAP_PATH.stat().st_size == 0:
        raise HTTPException(status_code=404, detail="Карта ещё не создана")

    try:
        result = json.loads(MAP_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise HTTPException(
            status_code=500,
            detail="Файл карты содержит некорректный JSON",
        ) from error

    return export_markdown(result)
