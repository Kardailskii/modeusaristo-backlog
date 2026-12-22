
import os
import httpx
from .snapshot import context,attach_snapshot,bind_corpus
from . import local_agents, ollama_agents
from synthesizer.schemas import ComposeRequest
from synthesizer.contracts import normalized_map,require
from synthesizer.quality_review import quality_review
from pydantic import ValidationError
import sqlite3
import uuid
from contextlib import asynccontextmanager
from typing import Literal, Optional

from fastapi import (
    FastAPI,
    HTTPException,
    Query,
    BackgroundTasks
)
from pydantic import BaseModel, Field

from database.db_manager import (
    init_db,
    get_available_professions,
    get_vacancies,
    get_discussions,
    get_knowledge_base,
    create_research,
    get_research,
    create_snapshot,
    get_snapshot,
    save_activity_map,
    list_maps,
    get_map,
    VersionConflict,
)

from backend.n8n_client import N8NClient
from backend.agent_shaping import (
    build_persona_request,
    normalize_persona_draft,
    build_interviewer_request,
    normalize_interview_assertion,
)

from Boyscout.smartest_update import (
    research_for_site,
    refresh_status
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="ModeusAristo API",
    description="API для работы с данными о профессиях и AI-агентах",
    version="1.0.0",
    lifespan=lifespan
)

n8n_client = N8NClient()

# Адрес сервиса Synthesizer (AGENTS-08/09: композиция идёт через Backend).
SYNTHESIZER_URL = os.getenv("SYNTHESIZER_URL", "http://127.0.0.1:8001").rstrip("/")


# Модели запросов

class Scope(BaseModel):
    research_id:str|None=None
    snapshot_id:str|None=None
    scout_snapshot_id:str|None=None


def agents_mode():
    """Режим агентов: local (extractive) | ollama | n8n | auto."""
    return os.environ.get("MODEUS_AGENTS", "n8n").strip().lower() or "n8n"


def local():
    return agents_mode() in ("local", "extractive")


def ollama_mode():
    return agents_mode() == "ollama"


def auto_mode():
    return agents_mode() == "auto"


def mode_label():
    mode = agents_mode()
    if mode in ("local", "extractive"):
        return "extractive"
    return mode


class PersonaRequest(Scope):
    profession: str


class QuestionRequest(Scope):
    message: str
    history: list[dict] = Field(default_factory=list)
    functions: Optional[list[str]] = None


class ExpertRequest(Scope):
    question: str
    persona: dict
    facts: list[dict]
    history: list[dict] = Field(default_factory=list)


class ScoutSearchRequest(BaseModel):
    force:bool=False
    profession: str
    level: Literal["Junior", "Middle", "Senior"]


def output(result,key):
    value=n8n_client._extract(result,key)
    if not isinstance(value,str) or not value.strip():
        raise HTTPException(502,f"Агент не вернул {key}")
    return value.strip()


def check_ids(ids,facts):
    valid={s for f in facts for s in f.get("evidence_ids",[])}
    if not isinstance(ids,list) or not all(isinstance(s,str) and s in valid for s in ids):
        raise HTTPException(502,"Агент вернул ссылку вне снимка")


# Преобразование статусов Smart Update

def normalize_status(status):
    statuses = {
        "not_started": "idle",
        "processing": "running",
        "scheduled": "running",
        "fresh": "completed"
    }

    return statuses.get(status, status)


# Основные методы API

@app.get("/")
def home():
    return {
        "message": "ModeusAristo API работает"
    }


@app.get("/health")
def health():
    mode = mode_label()
    return {
        "status": "ok",
        "service": "backend",
        "agents": mode,
        "model": ollama_agents.model_name() if mode in ("ollama", "auto") else None,
    }


@app.get("/api/agents")
def agent_mode():
    mode = mode_label()
    info = {
        "mode": mode,
        "agents": ["Persona", "Interviewer", "Expert", "Synthesizer"],
    }
    if mode in ("ollama", "auto"):
        info["model"] = ollama_agents.model_name()
        info["ollama_url"] = os.getenv("OLLAMA_URL", ollama_agents.DEFAULT_URL)
        info["ollama_available"] = ollama_agents.available()
        info["models"] = ollama_agents.models()
    return info

@app.get("/api/professions")
def professions():
    return get_available_professions()


class ProfessionProfileRequest(BaseModel):
    name: str
    queries: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)


class ProfessionSuggestRequest(BaseModel):
    name: str


def _suggest_profession_profile(name: str) -> dict:
    from Boyscout.professions import suggest_profile
    clean = " ".join(str(name or "").strip().split())
    if len(clean) < 2 or len(clean) > 80:
        raise HTTPException(status_code=422, detail="Название профессии должно быть от 2 до 80 символов")
    try:
        ai = ollama_agents.suggest_profession(clean)
        return {
            "name": clean,
            "queries": list(ai.get("queries") or []),
            "tags": list(ai.get("tags") or []),
            "mode": "ollama",
            "model": ai.get("model"),
        }
    except Exception:
        fallback = suggest_profile(clean)
        return {
            "name": fallback["name"],
            "queries": fallback["queries"],
            "tags": fallback["tags"],
            "mode": "heuristic",
        }


@app.get("/scout/professions")
def scout_professions():
    from Boyscout.professions import profiles
    return {"professions": profiles()}


@app.post("/scout/professions/suggest")
def suggest_scout_profession(request: ProfessionSuggestRequest):
    return _suggest_profession_profile(request.name)


@app.post("/scout/professions")
def add_scout_profession(request: ProfessionProfileRequest):
    from Boyscout.professions import register_profession
    queries = list(request.queries or [])
    tags = list(request.tags or [])
    if not queries or not tags:
        suggested = _suggest_profession_profile(request.name)
        queries = queries or suggested["queries"]
        tags = tags or suggested["tags"]
    try:
        return register_profession(request.name, queries, tags)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# Получение полной карточки профессии

@app.get("/api/professions/{profession}")
def get_profession(profession: str):
    available = get_available_professions()

    if profession not in available:
        raise HTTPException(
            status_code=404,
            detail="Профессия не найдена"
        )

    knowledge = get_knowledge_base(profession)
    vacancies_data = get_vacancies(profession, limit=10)
    discussions_data = get_discussions(profession, limit=20)

    return {
        "profession": {
            "name": profession
        },
        "vacancies": vacancies_data or [],
        "forum_discussions": discussions_data or [],
        "knowledge_base": knowledge
    }


# Smart Update: поиск профессии

@app.post("/scout/search")
def scout_search(
    request: ScoutSearchRequest,
    background_tasks: BackgroundTasks
):
    result = research_for_site(
        request.profession,
        background_tasks,force=request.force
    )

    result["level"] = request.level

    result["status"] = (
        "loading"
        if result["data_mode"] == "loading"
        else "ready"
    )

    result["refresh_status"] = normalize_status(
        result["refresh_status"]
    )

    return result


# Smart Update: получение статуса

@app.get("/scout/status/{profession}")
def scout_status(profession: str):
    result = refresh_status(profession)

    result["status"] = normalize_status(
        result["status"]
    )

    return result


# Получение вакансий

@app.get("/api/professions/{profession}/vacancies")
def vacancies(
    profession: str,
    limit: int = Query(default=10, ge=1, le=1000)
):
    available = get_available_professions()

    if profession not in available:
        raise HTTPException(
            status_code=404,
            detail="Профессия не найдена"
        )

    return get_vacancies(profession, limit=limit)


# Получение обсуждений

@app.get("/api/professions/{profession}/discussions")
def discussions(
    profession: str,
    limit: int = Query(default=20, ge=1, le=1000)
):
    available = get_available_professions()

    if profession not in available:
        raise HTTPException(
            status_code=404,
            detail="Профессия не найдена"
        )

    return get_discussions(profession, limit=limit)


# Получение базы знаний

@app.get("/api/professions/{profession}/knowledge-base")
def knowledge_base(profession: str):
    result = get_knowledge_base(profession)

    if result is None:
        raise HTTPException(
            status_code=404,
            detail="База знаний не найдена"
        )

    return result


# Persona Builder

@app.post("/api/ai/persona")
def build_persona(request: PersonaRequest):
    available = get_available_professions()

    if request.profession not in available:
        raise HTTPException(
            status_code=404,
            detail="Профессия не найдена"
        )

    try:
        context(request)
        facts = n8n_client.get_facts(request.profession, request.research_id, request.snapshot_id)
        packet = build_persona_request(request.profession, facts)
        if local():
            result = local_agents.persona(request.profession, facts)
        elif ollama_mode():
            result = ollama_agents.persona(request.profession, facts)
        elif auto_mode():
            try:
                result = ollama_agents.persona(request.profession, facts)
            except ollama_agents.OllamaError:
                result = local_agents.persona(request.profession, facts)
        else:
            result = n8n_client.build_persona(packet)

        raw_persona = n8n_client._extract(result, "persona")
        try:
            persona = normalize_persona_draft(raw_persona).model_dump()
        except ValidationError as exc:
            raise HTTPException(502,"Неверный формат Persona") from exc
        check_ids(persona["evidence_ids"],facts)
        if not persona["functions"]:
            raise HTTPException(502,"Persona не вернула функции специалиста")

        return {
            "facts": facts,
            "persona": persona,
            "mode": (
                result.get("mode")
                if isinstance(result, dict) else None
            )
        }

    except RuntimeError as error:
        raise HTTPException(
            status_code=502,
            detail=str(error)
        )


# Interviewer

@app.post("/api/ai/question")
def get_question(request: QuestionRequest):
    try:
        packet = build_interviewer_request(
            request.message,
            request.history,
            request.functions,
        )
        context(request)
        prompt=packet["message"]
        if packet["functions"]:
            prompt+="\nФункции: "+", ".join(packet["functions"])
        if local():
            result = local_agents.question(packet["functions"], request.history)
        elif ollama_mode():
            result = ollama_agents.question(packet["functions"], request.history)
        elif auto_mode():
            try:
                result = ollama_agents.question(packet["functions"], request.history)
            except ollama_agents.OllamaError:
                result = local_agents.question(packet["functions"], request.history)
        else:
            result = n8n_client.get_question(prompt, packet["history"])

        question = output(result, "question")
        question_id = (
            request.history[-1].get("id")
            if request.history else None
        )
        assertion = normalize_interview_assertion(
            {"question": question},
            question_id,
        ).model_dump()

        return {
            "question": question,
            "assertion": assertion,
            "mode": (
                result.get("mode")
                if isinstance(result, dict) else None
            )
        }

    except RuntimeError as error:
        raise HTTPException(
            status_code=502,
            detail=str(error)
        )


# Expert

@app.post("/api/ai/answer")
def ask_expert(request: ExpertRequest):
    try:
        research,_=context(request)
        facts=n8n_client.get_facts(research["profession"],request.research_id,request.snapshot_id) if research else request.facts
        check_ids(request.persona.get("evidence_ids",[]),facts)
        if local():
            result = local_agents.answer(request.question, facts, request.history)
        elif ollama_mode():
            result = ollama_agents.answer(
                request.question, facts, request.history, request.persona
            )
        elif auto_mode():
            try:
                result = ollama_agents.answer(
                    request.question, facts, request.history, request.persona
                )
            except ollama_agents.OllamaError:
                result = local_agents.answer(request.question, facts, request.history)
        else:
            result = n8n_client.ask_expert(
                request.question, request.persona, facts, request.history
            )
        answer=output(result,"answer")
        body=result.get("data",result) if isinstance(result,dict) else {}
        body=body if isinstance(body,dict) else {}
        ids=body.get("evidence_ids",[])
        check_ids(ids,facts)
        action=body.get("action")
        if action and (not isinstance(action,str) or action not in answer):
            raise HTTPException(502,"Действие отсутствует в ответе Expert")
        return {"answer":answer,"action":action,"evidence_ids":ids,
                "mode":result.get("mode","synthetic") if isinstance(result,dict) else "synthetic"}
    except RuntimeError as error:
        raise HTTPException(
            status_code=502,
            detail=str(error)
        )


class ZunSuggestRequest(Scope):
    profession: str
    action_title: str
    action_context: str = ""
    expected_result: str = ""
    persona: Optional[dict] = None


@app.post("/api/ai/zun")
def suggest_zun(request: ZunSuggestRequest):
    try:
        research, _ = context(request)
        if research:
            profession = research["profession"]
            facts = n8n_client.get_facts(profession, request.research_id, request.snapshot_id)
        else:
            profession = request.profession
            facts = n8n_client.get_facts(profession)
        facts = facts or []
        persona_data = request.persona if isinstance(request.persona, dict) else None
        if local():
            result = local_agents.suggest_zun(
                request.action_title, request.action_context, request.expected_result, facts
            )
        elif ollama_mode():
            try:
                result = ollama_agents.suggest_zun(
                    request.action_title, facts, request.action_context,
                    request.expected_result, persona_data,
                )
            except ollama_agents.OllamaError:
                result = local_agents.suggest_zun(
                    request.action_title, request.action_context, request.expected_result, facts
                )
        elif auto_mode():
            try:
                result = ollama_agents.suggest_zun(
                    request.action_title, facts, request.action_context,
                    request.expected_result, persona_data,
                )
            except ollama_agents.OllamaError:
                result = local_agents.suggest_zun(
                    request.action_title, request.action_context, request.expected_result, facts
                )
        else:
            raise HTTPException(503, "Предложение ЗУН доступно в режимах ollama, auto или extractive.")
        raw_items = result.get("suggestions") if isinstance(result, dict) else None
        if not isinstance(raw_items, list) or not raw_items:
            raise HTTPException(502, "Агент не предложил ЗУН.")
        valid = {sid for f in facts for sid in (f.get("evidence_ids") or [])}
        cleaned = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            kind = item.get("kind")
            description = item.get("description")
            rationale = item.get("rationale")
            assessment = item.get("assessment")
            if kind not in ("knowledge", "ability", "skill"):
                continue
            if not all(isinstance(v, str) and v.strip() for v in (description, rationale, assessment)):
                continue
            ids = [i for i in (item.get("evidence_ids") or []) if isinstance(i, str) and i in valid]
            cleaned.append({
                "kind": kind,
                "description": description.strip(),
                "rationale": rationale.strip(),
                "assessment": assessment.strip(),
                "evidence_ids": ids,
            })
        if not cleaned:
            raise HTTPException(502, "Агент не предложил корректных ЗУН.")
        return {
            "suggestions": cleaned,
            "mode": result.get("mode", "synthetic"),
            "model": result.get("model"),
        }
    except RuntimeError as error:
        raise HTTPException(status_code=502, detail=str(error))


# Synthesizer: композиция карты деятельности (AGENTS-08/09)
# Вместо недоступного n8n-воркфлоу /webhook/compose маршрутизируем
# запрос в сервис Synthesizer (POST /compose).

@app.post("/api/ai/compose")
async def compose(request: ComposeRequest):
    available = get_available_professions()

    if request.profession not in available:
        # Допускаем композицию и для профессий вне списка, если передан scout.
        if request.scout is None:
            raise HTTPException(
                status_code=404,
                detail="Профессия не найдена в Backend"
            )

    payload = request.model_dump(exclude_none=True)

    bind_corpus(request,payload)

    # Нормализуем scout.profession в {name} (AGENTS-07).
    scout = payload.get("scout")
    if isinstance(scout, dict):
        prof = scout.get("profession")
        if not isinstance(prof, dict) or not isinstance(prof.get("name"), str):
            name = prof if isinstance(prof, str) and prof.strip() else request.profession
            scout["profession"] = {"name": name}
        payload["scout"] = scout

    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            response = await client.post(
                f"{SYNTHESIZER_URL}/compose",
                json=payload,
            )
            response.raise_for_status()
            return response.json()

    except httpx.HTTPStatusError as error:
        raise HTTPException(
            status_code=error.response.status_code,
            detail=error.response.text,
        )

    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail="Synthesizer недоступен. Убедитесь, что он запущен на 8001.",
        )


# --- Исследования, снимки источников и карты (AGENTS-07 / AGENTS-09) ---

class ResearchCreate(BaseModel):
    profession: str
    level: str = "Junior"


class SnapshotCreate(BaseModel):
    scout_snapshot_id: str | None = None
    sources: Optional[dict] = None
    empty: bool = False


class MapSaveRequest(BaseModel):
    research_id: str
    snapshot_id: str
    version: int = 1
    expected_version: Optional[int] = None
    map: dict


@app.get("/api/researches")
def research_index():
    from database.db_manager import get_connection
    from contextlib import closing
    with closing(get_connection()) as db:
        return [dict(row) for row in db.execute("""
        SELECT r.id,r.profession,r.level,m.id AS map_id,m.version,m.snapshot_id,m.created_at
        FROM researches r JOIN activity_maps m ON r.id=m.research_id
        ORDER BY m.rowid DESC""")]


@app.post("/api/researches")
def create_research_endpoint(request: ResearchCreate):
    """Создаёт исследование и возвращает research_id (AGENTS-07)."""

    research_id = f"research-{uuid.uuid4().hex[:12]}"

    create_research(
        request.profession,
        request.level,
        research_id,
    )

    return {
        "research_id": research_id,
        "profession": request.profession,
        "level": request.level,
    }


@app.get("/api/researches/{research_id}")
def get_research_endpoint(research_id: str):
    research = get_research(research_id)

    if research is None:
        raise HTTPException(status_code=404, detail="Исследование не найдено")

    return research


@app.post("/api/researches/{research_id}/snapshots")
def create_snapshot_endpoint(research_id: str, request: SnapshotCreate):
    """Сохраняет неизменяемый снимок корпуса источников (AGENTS-07).

    Если тело не содержит sources, снимок строится из уже сохранённых
    реальных данных профессии (путь для первого прогона MVP1).
    """

    research = get_research(research_id)
    if research is None:
        raise HTTPException(status_code=404, detail="Исследование не найдено")

    if request.empty:
        snapshot_id = f"snapshot-{uuid.uuid4().hex[:12]}"
        create_snapshot(
            research_id,
            snapshot_id,
            {"vacancies": [], "forum_discussions": [], "knowledge_base": None},
        )
        return {"research_id": research_id, "snapshot_id": snapshot_id}

    ref=attach_snapshot(research_id,request.sources,request.scout_snapshot_id)
    if ref:
        return ref
    if request.sources is not None:
        sources = request.sources
    else:
        profession = research["profession"]
        sources = {
            "vacancies": get_vacancies(profession, limit=1000) or [],
            "forum_discussions": get_discussions(profession, limit=1000) or [],
            "knowledge_base": get_knowledge_base(profession),
        }

    snapshot_id = f"snapshot-{uuid.uuid4().hex[:12]}"
    create_snapshot(research_id, snapshot_id, sources)

    return {"research_id": research_id, "snapshot_id": snapshot_id}


@app.get("/api/researches/{research_id}/snapshots/{snapshot_id}")
def get_snapshot_endpoint(research_id: str, snapshot_id: str):
    snapshot = get_snapshot(research_id, snapshot_id)

    if snapshot is None:
        raise HTTPException(status_code=404, detail="Снимок не найден")

    return snapshot


@app.post("/api/maps")
def save_map_endpoint(request: MapSaveRequest):
    """Валидирует и сохраняет карту как новую версию исследования (AGENTS-09)."""

    owner,archive=context(request)
    map_data = request.map
    require(request.version>=1,"Некорректная версия")
    require(map_data.get("profession")==owner["profession"],"Профессия не совпадает с исследованием")
    for k in ("research_id","snapshot_id","version"):
        require(map_data.get(k,getattr(request,k))==getattr(request,k),f"Не совпадает {k}")
    if "sources" in archive:
        require(map_data.get("scout_snapshot_id",archive["snapshot_id"])==archive["snapshot_id"],"Неверный снимок Scout")
        require(map_data.get("sources",archive["sources"])==archive["sources"],"Изменены источники снимка")
    checked=normalized_map(map_data)
    if "quality_review" in map_data:
        map_data["quality_review"]=quality_review(checked)

    if not isinstance(map_data, dict):
        raise HTTPException(status_code=422, detail="Карта должна быть объектом")

    nodes = map_data.get("nodes")
    if not isinstance(nodes, list) or not nodes:
        raise HTTPException(
            status_code=422, detail="В карте отсутствуют узлы"
        )

    if not isinstance(map_data.get("profession"), str) or not map_data["profession"].strip():
        raise HTTPException(
            status_code=422, detail="В карте отсутствует название профессии"
        )

    require(
        request.expected_version is None or request.expected_version >= 0,
        "Некорректная ожидаемая версия",
    )

    try:
        map_id = save_activity_map(
            request.research_id,
            request.snapshot_id,
            request.version,
            map_data,
            expected_version=request.expected_version,
        )
    except VersionConflict as error:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "Карта устарела: в исследовании уже есть более новая версия.",
                "expected_version": error.expected_version,
                "actual_version": error.actual_version,
                "map_id": error.map_id,
            },
        )
    except sqlite3.IntegrityError as error:
        # Нарушение внешнего ключа: нет такого исследования/снимка
        # или версия с таким номером уже существует.
        raise HTTPException(
            status_code=422,
            detail=f"Не удалось сохранить карту (проверьте research_id/snapshot_id): {error}",
        )

    return {
        "map_id": map_id,
        "research_id": request.research_id,
        "snapshot_id": request.snapshot_id,
        "version": request.version,
    }


@app.get("/api/maps")
def list_maps_endpoint(research_id: str):
    """Возвращает список версий карт исследования."""

    return list_maps(research_id)


@app.get("/api/maps/{map_id}")
def get_map_endpoint(map_id: str):
    """Возвращает конкретную сохранённую карту для редактора."""

    saved = get_map(map_id)

    if saved is None:
        raise HTTPException(status_code=404, detail="Карта не найдена")

    return saved
