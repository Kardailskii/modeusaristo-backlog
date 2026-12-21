"""Тесты формирования/разбора пакетов агентов (AGENTS-04 / AGENTS-05).

n8n-воркфлоу Persona Builder и Interviewer отсутствуют в базовой ветке,
поэтому проверяется именно та часть, что входит в зону бэкенда:
структурированные запросы и разбор ответов в PersonaDraft / InterviewAssertion.
"""

from backend.agent_shaping import (
    build_persona_request,
    normalize_persona_draft,
    build_interviewer_request,
    normalize_interview_assertion,
)


def test_persona_request_is_structured():
    facts = [
        {
            "fact_id": "fact-1",
            "fragment": "Пишет тесты",
            "source_link": "/api/professions/X/vacancies",
            "evidence_ids": ["vacancy:10"],
        }
    ]

    packet = build_persona_request("QA Engineer", facts)

    assert packet["profession"] == "QA Engineer"
    assert packet["facts"][0]["fragment"] == "Пишет тесты"
    assert packet["facts"][0]["evidence_ids"] == ["vacancy:10"]


def test_persona_draft_normalization():
    raw = {
        "role_boundaries": ["Тестирует ПО"],
        "functions": ["Функциональное тестирование", 123],
        "hypotheses": ["Автоматизирует регресс"],
        "gaps": ["Нет данных по нагрузочному тестированию"],
    }

    draft = normalize_persona_draft(raw)

    assert isinstance(draft, object)
    assert draft.role_boundaries == ["Тестирует ПО"]
    assert draft.functions == ["Функциональное тестирование", "123"]
    assert "Автоматизирует регресс" in draft.hypotheses
    assert draft.gaps


def test_interviewer_request_carries_functions():
    packet = build_interviewer_request(
        "Расскажите о задачах",
        [{"id": "m1", "role": "user", "content": "Привет"}],
        functions=["Функциональное тестирование"],
    )

    assert packet["message"] == "Расскажите о задачах"
    assert packet["functions"] == ["Функциональное тестирование"]
    assert packet["history"]


def test_interview_assertion_tied_to_question():
    assertion = normalize_interview_assertion(
        {"question": "Какие инструменты используете?", "status": "approved"},
        question_id="m1",
    )

    assert assertion.question_id == "m1"
    assert "инструменты" in assertion.assertion.lower()
    assert assertion.status == "approved"
