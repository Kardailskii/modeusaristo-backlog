from uuid import uuid4
import re
import hashlib

from .schemas import PersonaDraft, InterviewAssertion


ACTION_PATTERNS = [
    {"pattern": r"\bизучаю\s+(логи|журналы)\b", "title": "Изучать логи"},
    {"pattern": r"\bвоспроизвожу\s+(проблему|ошибку)\b", "title": "Воспроизводить проблему"},
    {"pattern": r"\bисправляю\s+(код|ошибки)\b", "title": "Исправлять код"},
    {"pattern": r"\bзапускаю\s+тесты\b", "title": "Запускать тесты"},
    {"pattern": r"\bпишу\s+тесты\b", "title": "Писать тесты"},
    {"pattern": r"\bпроверяю\s+(код|работу|результат)\b", "title": "Проверять код и результат"},
    {"pattern": r"\bсоздаю\s+функции\b", "title": "Создавать функции"},
]


def _stable_id(*parts: str) -> str:
    """Детерминированный ID узла в рамках одной версии карты.

    Один и тот же вход даёт одинаковые ID при повторной сборке,
    поэтому ссылки evidence и сравнение версий остаются корректными
    (требование AGENTS-08: стабильные ID в рамках версии).
    """
    digest = hashlib.sha1(
        "|".join(str(p) for p in parts).encode("utf-8")
    ).hexdigest()[:12]
    return f"n-{digest}"


def _as_list(value):
    """Возвращает список только для корректного списка."""
    return value if isinstance(value, list) else []


def _clean_strings(values):
    """Оставляет непустые строки без дубликатов."""
    result = []
    seen = set()

    for value in values:
        if not isinstance(value, str):
            continue

        value = value.strip()
        normalized = value.casefold()

        if value and normalized not in seen:
            seen.add(normalized)
            result.append(value)

    return result


TASK_TITLE_LIMIT = 110
MAX_TASKS_PER_FUNCTION = 12


def _short_title(text, limit: int = TASK_TITLE_LIMIT) -> str:
    """Короткий заголовок задачи из длинной обязанности вакансии."""
    text = re.sub(r"\s+", " ", str(text or "")).strip(" •-–—;:.")
    # Сначала пробуем взять первую фразу/пункт списка.
    head = re.split(r"(?<=[.!?;])\s+|\s*[•·]\s*", text, maxsplit=1)[0].strip(" -–—;:.")
    if 8 <= len(head) <= limit:
        return head
    if len(text) <= limit:
        return text
    cut = text[:limit]
    if " " in cut:
        cut = cut.rsplit(" ", 1)[0]
    return cut.rstrip(" ,;:-–—") + "…"


def _prefixes(text) -> set:
    """Грубый стемминг для сопоставления русских слов."""
    return {
        word[:4]
        for word in re.findall(r"[a-zа-яё0-9+#]{4,}", str(text or "").lower())
    }


def _similar_actions(first, second) -> bool:
    """Похожи ли формулировки действий (с учётом морфологии глаголов)."""
    left, right = _prefixes(first), _prefixes(second)
    if not left or not right:
        return False
    return len(left & right) / len(left | right) >= 0.6


def _dedupe_assertions(assertions) -> list:
    """Объединяет дублирующиеся утверждения интервью в одно действие."""
    merged = []
    for assertion in assertions or []:
        title = str(getattr(assertion, "assertion", "") or "").strip()
        question_id = getattr(assertion, "question_id", None)
        evidence_ids = [
            str(item) for item in (getattr(assertion, "evidence_ids", []) or [])
        ]
        status = str(getattr(assertion, "status", "needs_review") or "needs_review")
        match = next(
            (item for item in merged if _similar_actions(item["title"], title)),
            None,
        )
        if match is None:
            merged.append({
                "title": title,
                "question_ids": [question_id] if question_id else [],
                "evidence_ids": list(dict.fromkeys(evidence_ids)),
                "statuses": [status],
            })
            continue
        if question_id and question_id not in match["question_ids"]:
            match["question_ids"].append(question_id)
        for evidence_id in evidence_ids:
            if evidence_id not in match["evidence_ids"]:
                match["evidence_ids"].append(evidence_id)
        match["statuses"].append(status)
    for item in merged:
        statuses = list(dict.fromkeys(item.pop("statuses")))
        item["status"] = statuses[0] if len(statuses) == 1 else "needs_review"
    return merged


def _assertion_task_title(items, limit: int = TASK_TITLE_LIMIT) -> str:
    """Осмысленный заголовок задачи из действий, полученных в интервью."""
    titles = []
    seen = set()
    for item in items:
        text = re.sub(r"\s+", " ", str(item.get("title", ""))).strip(
            " •-–—;:."
        )
        key = text.casefold()
        if text and key not in seen:
            seen.add(key)
            titles.append(text)
    if not titles:
        return "Задачи из интервью"
    title = titles[0]
    title = title[0].upper() + title[1:]
    if len(title) > limit:
        cut = title[:limit]
        if " " in cut:
            cut = cut.rsplit(" ", 1)[0]
        title = cut.rstrip(" ,;:-–—") + "…"
    return title


def _assign_function(title, function_ids, function_titles, counts):
    """Подбирает функцию для задачи/действия: по словам, иначе балансируя."""
    if not function_ids:
        return None
    if len(function_ids) == 1:
        return function_ids[0]
    words = _prefixes(title)
    best = None
    best_score = 0
    for fid, ftitle in zip(function_ids, function_titles):
        score = len(words & _prefixes(ftitle))
        if score > best_score:
            best, best_score = fid, score
    if best is not None:
        return best
    # Нет совпадений — отдаём функции с наименьшим числом задач.
    return min(function_ids, key=lambda fid: counts.get(fid, 0))


def compose_map(
    profession: str,
    scout: dict,
    transcript: list,
    persona: PersonaDraft | None = None,
    assertions: list[InterviewAssertion] | None = None,
):
    if not isinstance(scout, dict):
        scout = {}

    if not isinstance(transcript, list):
        transcript = []

    # 1. Подготавливаем интервью
    messages = {
        message["id"]: message
        for message in transcript
        if (
            isinstance(message, dict)
            and isinstance(message.get("id"), str)
            and message["id"]
            and isinstance(message.get("text"), str)
        )
    }

    # 2. Получаем данные Backend
    vacancies = [
        item for item in _as_list(scout.get("vacancies"))
        if isinstance(item, dict)
    ]

    discussions = [
        item for item in _as_list(scout.get("forum_discussions"))
        if isinstance(item, dict)
    ]

    knowledge_base = scout.get("knowledge_base")
    if not isinstance(knowledge_base, dict):
        knowledge_base = {}

    ai_analysis = knowledge_base.get("ai_analysis")
    if not isinstance(ai_analysis, dict):
        ai_analysis = {}

    # 3. Собираем источники
    source_ids = []

    for item in vacancies + discussions:
        source_id = item.get("id")
        if source_id is not None and str(source_id).strip():
            source_ids.append(str(source_id))

    # Источники примеров обязанностей из knowledge_base
    responsibility_examples = []

    for example in _as_list(knowledge_base.get("responsibility_examples")):
        if not isinstance(example, dict):
            continue

        text = example.get("text")
        source_url = example.get("source_url")

        if not isinstance(text, str) or not text.strip():
            continue

        source_id = example.get("source_id") or (
            source_url.strip()
            if isinstance(source_url, str) and source_url.strip()
            else None
        )

        if source_id:
            source_ids.append(source_id)

        responsibility_examples.append({
            "text": text.strip(),
            "source_id": source_id,
        })

    source_ids = list(dict.fromkeys(source_ids))

    # 4. Определяем демонстрационные данные
    is_mock = (
        scout.get("data_mode") == "mock"
        or any(item.get("is_mock", False) for item in vacancies + discussions)
        or any(message.get("is_mock", False) for message in messages.values())
    )

    data_mode = scout.get("data_mode", "unknown")
    if data_mode == "cached":
        # Scout отдаёт сохранённый реальный снимок как cached (P1-6).
        data_mode = "real"
    if data_mode not in {"mock", "real", "unknown"}:
        data_mode = "unknown"

    if is_mock:
        data_mode = "mock"

    # 5. Формирование доказательств
    def make_evidence(message_ids=None, evidence_source_ids=None):
        message_ids = message_ids or []
        evidence_source_ids = evidence_source_ids or []

        valid_message_ids = [
            message_id
            for message_id in dict.fromkeys(message_ids)
            if message_id in messages
        ]

        valid_source_ids = [
            str(source_id)
            for source_id in dict.fromkeys(evidence_source_ids)
            if source_id is not None and str(source_id) in source_ids
        ]

        return {
            "evidence_message_ids": valid_message_ids,
            "evidence_source_ids": valid_source_ids,
            "quotes": [
                messages[message_id]["text"]
                for message_id in valid_message_ids
            ],
        }

    # 6. Извлекаем обязанности из вакансий
    responsibilities = []

    for vacancy in vacancies:
        vacancy_id = vacancy.get("id")
        vacancy_id = str(vacancy_id) if vacancy_id is not None else None

        duties = vacancy.get("responsibilities")
        for responsibility in ([duties] if isinstance(duties,str) else _as_list(duties)):
            if isinstance(responsibility, str) and responsibility.strip():
                responsibilities.append({
                    "title": responsibility.strip(),
                    "source_id": vacancy_id,
                    "source_type": "vacancy",
                })

    # Добавляем примеры обязанностей из базы знаний.
    # Это кандидаты на проверку, а не подтверждённые задачи.
    for example in responsibility_examples:
        responsibilities.append({
            "title": example["text"],
            "source_id": example["source_id"],
            "source_type": "knowledge_base_example",
        })

    unique_responsibilities = []
    seen_responsibilities = set()

    for item in responsibilities:
        # Заголовок задачи — короткая формулировка, а не полотно текста вакансии.
        short = _short_title(item["title"])
        if not short:
            continue
        normalized = short.casefold()

        if normalized not in seen_responsibilities:
            seen_responsibilities.add(normalized)
            unique_responsibilities.append({**item, "title": short})

    # 7. Навыки и требования из вакансий
    skills = []
    requirements = []
    vacancy_descriptions = []

    for vacancy in vacancies:
        skills.extend(
            item for item in _as_list(vacancy.get("skills"))
            if isinstance(item, str) and item.strip()
        )

        requirements.extend(
            item for item in _as_list(vacancy.get("requirements"))
            if isinstance(item, str) and item.strip()
        )

        description = vacancy.get("description")

        if isinstance(description, str) and description.strip():
            vacancy_descriptions.append({
                "text": description.strip(),
                "source_id": (
                    str(vacancy["id"])
                    if vacancy.get("id") is not None else None
                ),
            })

    # 8. Навыки из knowledge_base.top_skills
    top_skills = []

    for item in _as_list(knowledge_base.get("top_skills")):
        if not isinstance(item, dict):
            continue

        skill = item.get("skill")
        count = item.get("vacancies_count")

        if isinstance(skill, str) and skill.strip():
            top_skills.append({
                "skill": skill.strip(),
                "vacancies_count": count,
            })

    # 9. Данные обсуждений
    discussion_questions = []
    discussion_texts = []

    for discussion in discussions:
        questions = discussion.get("questions")

        if isinstance(questions, list):
            discussion_questions.extend(
                item for item in questions
                if isinstance(item, str) and item.strip()
            )

        title = discussion.get("title")
        text = discussion.get("text")

        discussion_id = discussion.get("id")
        discussion_id = (
            str(discussion_id) if discussion_id is not None else None
        )

        if isinstance(title, str) and title.strip():
            discussion_questions.append(title.strip())

        if isinstance(text, str) and text.strip():
            discussion_texts.append({
                "text": text.strip(),
                "source_id": discussion_id,
            })

    discussion_questions = _clean_strings(discussion_questions)
    skills = _clean_strings(skills)
    requirements = _clean_strings(requirements)

    # 10. Технические вопросы из базы знаний
    technical_questions = []

    for item in _as_list(
        knowledge_base.get("technical_question_examples")
    ):
        if not isinstance(item, dict):
            continue

        question = item.get("question")
        answer = item.get("answer_example")
        source_url = item.get("source_url")

        if not isinstance(question, str) or not question.strip():
            continue

        technical_questions.append({
            "question": question.strip(),
            "answer_example": answer if isinstance(answer, str) else "",
            "source_url": source_url if isinstance(source_url, str) else None,
            "published_at": item.get("published_at"),
        })

    # 11. Оговорки и AI-анализ
    caveats = _clean_strings(
        _as_list(knowledge_base.get("caveats"))
    )

    ai_context = {
        "profession_description": ai_analysis.get("profession_description"),
        "key_skills": _clean_strings(
            _as_list(ai_analysis.get("key_skills"))
        ),
        "typical_tasks": _clean_strings(
            _as_list(ai_analysis.get("typical_tasks"))
        ),
        "technical_challenges": _clean_strings(
            _as_list(ai_analysis.get("technical_challenges"))
        ),
        "interview_topics": _clean_strings(
            _as_list(ai_analysis.get("interview_topics"))
        ),
        "persona_context": _clean_strings(
            _as_list(ai_analysis.get("persona_context"))
        ),
    }

    # 12. Создаём корень карты (стабильный ID)
    profession_id = _stable_id("profession", profession)

    nodes = [{
        "id": profession_id,
        "parent_id": None,
        "kind": "profession",
        "title": profession,
        "operationality": "non_operational",
        "evidence": make_evidence(evidence_source_ids=source_ids),
        "review_status": "needs_review",
        "is_mock": is_mock,
        "review_notes": [],
    }]

    methodologist_questions = []

    # 13. Функции из Persona (структурированное интервью, AGENTS-04/08)
    function_ids = []

    if persona is not None and getattr(persona, "functions", None):
        for idx, func_title in enumerate(persona.functions):
            func_title = func_title.strip()
            if not func_title:
                continue
            fid = _stable_id("function", profession_id, idx, func_title)
            nodes.append({
                "id": fid,
                "parent_id": profession_id,
                "kind": "function",
                "title": func_title,
                "operationality": "uncertain",
                "evidence": make_evidence(evidence_source_ids=persona.evidence_ids),
                "review_status": "needs_review",
                "is_mock": is_mock,
                "review_notes": [
                    "Функция предложена Persona Builder. "
                    "Требуется проверка методологом."
                ],
            })
            function_ids.append(fid)

        if getattr(persona, "gaps", None):
            methodologist_questions.append(
                "Уточните у интервьюера пробелы Persona: "
                + "; ".join(persona.gaps)
            )

    # 14. Функции из интервью (эвристика)
    function_message_ids = [
        message_id
        for message_id, message in messages.items()
        if re.search(
            r"\b(api|апи|программ\w*|код\w*)",
            message["text"],
            re.IGNORECASE,
        )
    ]

    has_professional_data = bool(
        unique_responsibilities or function_message_ids or function_ids or assertions
    )

    if not function_ids:
        if has_professional_data:
            function_id = _stable_id(
                "function", profession_id, "software"
            )

            software_context = bool(function_message_ids) or any(
                re.search(
                    r"\b(python|программирование|разработка|software|api)\b",
                    item["title"],
                    re.IGNORECASE,
                )
                for item in unique_responsibilities
            )

            function_title = (
                "Разработка и поддержка программных решений"
                if software_context
                else "Выполнение профессиональных функций"
            )

            function_source_ids = [
                item["source_id"]
                for item in unique_responsibilities
                if item["source_id"]
            ]

            nodes.append({
                "id": function_id,
                "parent_id": profession_id,
                "kind": "function",
                "title": function_title,
                "operationality": "uncertain",
                "evidence": make_evidence(
                    message_ids=function_message_ids,
                    evidence_source_ids=function_source_ids,
                ),
                "review_status": "needs_review",
                "is_mock": is_mock,
                "review_notes": [
                    "Функция сформирована на основе источников и/или "
                    "интервью. Требуется проверка методологом."
                ],
            })
            function_ids = [function_id]

        else:
            methodologist_questions.append(
                "Какие основные функции выполняет специалист?"
            )

    # 15. Задачи и действия (по всем функциям Persona, а не только по первой)
    function_titles = []
    for fid in function_ids:
        function_titles.append(
            next(item["title"] for item in nodes if item["id"] == fid)
        )

    task_counts = {fid: 0 for fid in function_ids}
    responsibilities_by_function = {fid: [] for fid in function_ids}
    for item in unique_responsibilities:
        fid = _assign_function(item["title"], function_ids, function_titles, task_counts)
        responsibilities_by_function[fid].append(item)
        task_counts[fid] += 1

    detected_actions = []
    structured = {a.question_id for a in assertions or []}
    for message_id, message in messages.items():
        if message_id in structured or message.get("speaker") in ("user", "interviewer"):
            continue
        for pattern in ACTION_PATTERNS:
            if re.search(
                pattern["pattern"],
                message["text"],
                re.IGNORECASE,
            ):
                detected_actions.append({
                    "title": pattern["title"],
                    "message_id": message_id,
                })

    actions_by_function = {fid: [] for fid in function_ids}
    for action in detected_actions:
        counts = {fid: len(items) for fid, items in actions_by_function.items()}
        fid = _assign_function(action["title"], function_ids, function_titles, counts)
        actions_by_function[fid].append(action)

    assertions_by_function = {fid: [] for fid in function_ids}
    for assertion in _dedupe_assertions(assertions):
        counts = {fid: len(items) for fid, items in assertions_by_function.items()}
        fid = _assign_function(
            assertion["title"], function_ids, function_titles, counts
        )
        assertions_by_function[fid].append(assertion)

    for function_id in function_ids:
        # Задачи из обязанностей вакансий и примеров базы знаний.
        for idx, responsibility in enumerate(
            responsibilities_by_function[function_id][:MAX_TASKS_PER_FUNCTION]
        ):
            is_example = (
                responsibility["source_type"] == "knowledge_base_example"
            )

            nodes.append({
                "id": _stable_id(
                    "task", function_id, idx, responsibility["title"]
                ),
                "parent_id": function_id,
                "kind": "task",
                "title": responsibility["title"],
                "operationality": "uncertain" if is_example else "operational",
                "evidence": make_evidence(
                    evidence_source_ids=[responsibility["source_id"]]
                ),
                "review_status": "needs_review",
                "is_mock": is_mock,
                "review_notes": [
                    (
                        "Пример обязанности из базы знаний. "
                        "Необходимо подтвердить, что это реальная задача."
                        if is_example
                        else
                        "Задача извлечена из обязанностей вакансии. "
                        "Требуется проверка методологом."
                    )
                ],
            })

        function_actions = actions_by_function.get(function_id) or []
        if function_actions:
            task_id = _stable_id(
                "task", function_id, "diagnose"
            )

            action_message_ids = list(dict.fromkeys(
                item["message_id"] for item in function_actions
            ))

            nodes.append({
                "id": task_id,
                "parent_id": function_id,
                "kind": "task",
                "title": "Диагностировать и исправлять ошибки",
                "operationality": "operational",
                "evidence": make_evidence(
                    message_ids=action_message_ids
                ),
                "review_status": "needs_review",
                "is_mock": is_mock,
                "review_notes": [],
            })

            for idx, action in enumerate(function_actions):
                nodes.append({
                    "id": _stable_id(
                        "action", task_id, idx, action["title"],
                        action["message_id"],
                    ),
                    "parent_id": task_id,
                    "kind": "action",
                    "title": action["title"],
                    "operationality": "operational",
                    "evidence": make_evidence(
                        message_ids=[action["message_id"]], evidence_source_ids=messages[action["message_id"]].get("source_ids",[])
                    ),
                    "review_status": "needs_review",
                    "is_mock": is_mock,
                    "review_notes": [],
                })

        # 16. Проверенные утверждения интервью (AGENTS-05/06/08)
        function_assertions = assertions_by_function.get(function_id) or []
        if function_assertions:
            task_id = _stable_id(
                "task", function_id, "assertions"
            )
            message_ids = [
                question_id
                for a in function_assertions
                for question_id in a["question_ids"]
            ]
            source_ids = [
                source_id
                for a in function_assertions
                for source_id in a["evidence_ids"]
            ]
            nodes.append({
                "id": task_id,
                "parent_id": function_id,
                "kind": "task",
                "title": _assertion_task_title(function_assertions),
                "operationality": "uncertain",
                "evidence": make_evidence(
                    message_ids=message_ids,
                    evidence_source_ids=source_ids,
                ),
                "review_status": "needs_review",
                "is_mock": is_mock,
                "review_notes": [
                    "Сформировано из утверждений Interviewer/Expert "
                    f"(действий: {len(function_assertions)})."
                ],
            })
            for idx, assertion in enumerate(function_assertions):
                nodes.append({
                    "id": _stable_id(
                        "action", task_id, idx, assertion["title"],
                        assertion["question_ids"][0]
                        if assertion["question_ids"] else "",
                    ),
                    "parent_id": task_id,
                    "kind": "action",
                    "title": assertion["title"],
                    "operationality": "uncertain",
                    "evidence": make_evidence(
                        message_ids=assertion["question_ids"],
                        evidence_source_ids=assertion["evidence_ids"],
                    ),
                    "review_status": assertion["status"],
                    "is_mock": is_mock,
                    "review_notes": [],
                })

    # 17. Вопросы методологу
    if skills or top_skills:
        skill_names = list(dict.fromkeys(
            skills + [item["skill"] for item in top_skills]
        ))

        methodologist_questions.append(
            "Проверьте необходимость следующих навыков: "
            + "; ".join(skill_names)
        )

    if requirements:
        methodologist_questions.append(
            "Проверьте требования к специалисту: "
            + "; ".join(requirements)
        )

    if discussion_questions:
        methodologist_questions.append(
            "Уточните следующие вопросы по профессии: "
            + "; ".join(discussion_questions)
        )

    if technical_questions:
        methodologist_questions.append(
            "Проверьте актуальность технических вопросов "
            "из базы знаний и их применимость к профессии."
        )

    if caveats:
        methodologist_questions.extend(caveats)

    if not source_ids and not messages:
        methodologist_questions.append(
            "Недостаточно исходных данных для построения карты."
        )

    # 18. Итоговая карта
    return {
        "profession": profession,
        "version": 1,
        "data_mode": data_mode,
        "nodes": nodes,
        "available_message_ids": list(messages.keys()),
        "available_source_ids": source_ids,
        "methodologist_questions": methodologist_questions,
        "scout_context": {
            "skills": skills,
            "requirements": requirements,
            "top_skills": top_skills,
            "discussion_questions": discussion_questions,
            "vacancy_descriptions": vacancy_descriptions,
            "discussion_texts": discussion_texts,
            "responsibility_examples": responsibility_examples,
            "technical_question_examples": technical_questions,
            "caveats": caveats,
            "ai_analysis": ai_context,
        },
    }
