"""Формирование и разбор пакетов агентов Persona Builder и Interviewer.

AGENTS-04 / AGENTS-05.

Сами агенты (Persona Builder, Interviewer) реализованы как n8n-воркфлоу,
которых нет в базовой ветке feature/streamlit-interface. Поэтому здесь
выполняется та часть, которая входит в зону бэкенда:

- AGENTS-04: структурированный запрос к Persona Builder
  (профессия + факты) и разбор ответа в PersonaDraft
  (роли/функции/гипотезы/пробелы);
- AGENTS-05: запрос к Interviewer с привязкой к функции и разбор
  ответа в InterviewAssertion (утверждение привязано к вопросу).
"""

from synthesizer.schemas import PersonaDraft, InterviewAssertion


def build_persona_request(profession: str, facts: list) -> dict:
    """Собирает пакет для Persona Builder (AGENTS-04)."""

    return {
        "profession": profession,
        "facts": [
            {
                "fact_id": fact.get("fact_id"),
                "fragment": fact.get("fragment"),
                "source_link": fact.get("source_link"),
                "evidence_ids": fact.get("evidence_ids", []),
            }
            for fact in facts
        ],
    }


def normalize_persona_draft(raw) -> PersonaDraft:
    """Приводит ответ Persona Builder к структуре PersonaDraft (AGENTS-04)."""

    if not isinstance(raw, dict):
        raw = {}

    functions = raw.get("functions") or raw.get("main_tasks")
    if not isinstance(functions, list):
        functions = []

    return PersonaDraft(
        role_boundaries=raw.get("role_boundaries") or ([raw["role"]] if isinstance(raw.get("role"),str) else []),
        evidence_ids=raw.get("evidence_ids") or [],
        functions=[str(item) for item in functions if str(item).strip()],
        hypotheses=raw.get("hypotheses", []),
        gaps=raw.get("gaps", []),
    )


def build_interviewer_request(
    message: str,
    history: list,
    functions: list | None = None,
) -> dict:
    """Собирает пакет для Interviewer с привязкой к функциям (AGENTS-05)."""

    return {
        "message": message,
        "history": history or [],
        "functions": functions or [],
    }


def normalize_interview_assertion(raw, question_id: str | None) -> InterviewAssertion:
    """Разбирает ответ Interviewer в InterviewAssertion (AGENTS-05).

    Утверждение жёстко привязывается к вопросу, которому оно
    соответствует (question_id).
    """

    if not isinstance(raw, dict):
        raw = {}

    assertion = raw.get("assertion") or raw.get("question") or ""
    if not isinstance(assertion, str):
        assertion = str(assertion)

    evidence_ids = raw.get("evidence_ids")
    if not isinstance(evidence_ids, list):
        evidence_ids = []

    status = raw.get("status", "needs_review")
    if status not in {
        "needs_review",
        "needs_evidence",
        "approved",
        "rejected",
    }:
        status = "needs_review"

    return InterviewAssertion(
        assertion=assertion.strip(),
        question_id=question_id,
        evidence_ids=[str(item) for item in evidence_ids],
        status=status,
    )
