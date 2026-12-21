from urllib.parse import urlencode
from database.db_manager import get_research, get_snapshot
from database.db_manager import (
    get_vacancies,
    get_discussions,
    get_knowledge_base,
)


def _resolve_source_link(profession: str, evidence_id: str) -> str | None:
    """Преобразует внутренний ID источника в ссылку внутри Backend API."""
    if evidence_id.startswith("vacancy:"):
        return f"/api/professions/{profession}/vacancies"

    if evidence_id.startswith("discussion:"):
        return f"/api/professions/{profession}/discussions"

    if evidence_id.startswith("knowledge_base:"):
        return f"/api/professions/{profession}/knowledge-base"

    return None


def build_facts(
    profession: str,
    research_id: str | None = None,
    snapshot_id: str | None = None,
    test_mode: bool = False,
):
    """Формирует факты о профессии на основе SQLite (AGENTS-03).

    Каждый факт теперь — это структура:
      {
        "fact_id":        уникальный ID факта,
        "fragment":       текстовый фрагмент-факт,
        "source_link":    ссылка на источник в Backend API,
        "evidence_ids":   список ID источников (вакансия/обсуждение/БЗ),
        "research_id":    привязка к исследованию,
        "snapshot_id":    привязка к снимку данных,
      }

    Факты привязываются к (research_id, snapshot_id), поэтому при
    смене снимка автоматически отбрасываются чужие/устаревшие
    источники. Факты с ID источников, отсутствующих в корпусе
    профессии, отбрасываются (reject foreign IDs).
    """
    if research_id or snapshot_id:
        research = get_research(research_id, test_mode) if research_id else None
        snapshot = get_snapshot(research_id, snapshot_id, test_mode) if research and snapshot_id else None
        records = snapshot["sources"].get("sources", []) if snapshot and research["profession"] == profession else []
        facts = []
        for record in records:
            text = record.get("text")
            if (record.get("snapshot_id") != snapshot_id or record.get("profession") != profession
                or record.get("is_mock") is not False or record.get("provenance") != "real"
                or not isinstance(text,str) or not text.strip()):
                continue
            sid = record["source_id"]
            ref = dict(profession=profession, snapshot_id=snapshot_id, source_id=sid,
                       source_version=record["source_version"])
            facts.append(dict(fact_id="fact:"+sid, fragment=text, research_id=research_id,
                              source_link="/scout/corpus/source?"+urlencode(ref), evidence_ids=[sid], **ref))
        return dict(facts=facts,research_id=research_id,snapshot_id=snapshot_id,
                    profession=profession,empty_corpus=not facts,rejected_facts=len(records)-len(facts))

    vacancies = get_vacancies(profession, limit=1000, test_mode=test_mode)
    discussions = get_discussions(profession, limit=1000, test_mode=test_mode)
    knowledge_base = get_knowledge_base(profession, test_mode=test_mode)

    facts = []
    rejected = 0

    # Множество допустимых ID источников для профессии.
    valid_source_ids = set()
    for vacancy in vacancies:
        if vacancy.get("id") is not None:
            valid_source_ids.add(f"vacancy:{vacancy['id']}")
    for discussion in discussions:
        if discussion.get("id") is not None:
            valid_source_ids.add(f"discussion:{discussion['id']}")

    if knowledge_base is not None and knowledge_base.get("id") is not None:
        valid_source_ids.add(f"knowledge_base:{knowledge_base['id']}")

    # Пустой корпус: нет ни вакансий, ни обсуждений, ни базы знаний.
    empty_corpus = (
        not vacancies and not discussions and knowledge_base is None
    )

    def add_fact(fragment: str, evidence_ids: list, fact_id: str):
        nonlocal rejected

        fragment = fragment.strip()
        if not fragment:
            return

        # Отбрасываем факты с чужими (неизвестными) ID источников.
        for evidence_id in evidence_ids:
            if evidence_id not in valid_source_ids:
                rejected += 1
                return

        facts.append({
            "fact_id": fact_id,
            "fragment": fragment,
            "source_link": (
                _resolve_source_link(profession, evidence_ids[0])
                if evidence_ids else None
            ),
            "evidence_ids": evidence_ids,
            "research_id": research_id,
            "snapshot_id": snapshot_id,
        })

    fact_index = 0

    def next_id():
        nonlocal fact_index
        fact_index += 1
        return f"fact-{profession}-{fact_index}"

    if knowledge_base is None:
        # Без базы знаний строим факты только из вакансий/обсуждений.
        pass
    else:
        analysis = knowledge_base.get("ai_analysis") or {}

        # Профессиональные задачи из базы знаний.
        for task in analysis.get("typical_tasks", []):
            if isinstance(task, str) and task.strip():
                add_fact(
                    task,
                    [f"knowledge_base:{knowledge_base['id']}"],
                    next_id(),
                )

        # Технологии, используемые в профессии.
        skills = analysis.get("key_skills") or []
        if skills:
            add_fact(
                "Использование технологий при разработке приложений",
                [f"knowledge_base:{knowledge_base['id']}"],
                next_id(),
            )

    # Обязанности и способы проверки из вакансий.
    for vacancy in vacancies:
        responsibilities = vacancy.get("responsibilities") or ""

        if not responsibilities.strip() or len(responsibilities) > 600:
            continue

        quality_check = []
        text = responsibilities.lower()

        if "pytest" in text:
            quality_check.append("Модульные и интеграционные тесты с pytest")

        if "тест" in text and not quality_check:
            quality_check.append("Проведение тестирования")

        if "кодревью" in text or "code review" in text:
            quality_check.append("Проверка кода (Code Review)")

        add_fact(
            responsibilities.strip(),
            [f"vacancy:{vacancy['id']}"],
            next_id(),
        )

    # Проблемы из обсуждений.
    problem_words = (
        "ошибка",
        "проблема",
        "не работает",
        "не могут",
        "не срабатывает",
        "missinggreenlet",
    )

    for discussion in discussions:
        title = discussion.get("title") or ""
        if not title:
            continue

        title_lower = title.lower()
        if any(word in title_lower for word in problem_words):
            add_fact(
                f"Решение технической проблемы: {title}",
                [f"discussion:{discussion['id']}"],
                next_id(),
            )

    return {
        "facts": facts,
        "rejected_facts": rejected,
        "empty_corpus": empty_corpus,
        "research_id": research_id,
        "snapshot_id": snapshot_id,
        "profession": profession,
    }
