from typing import Any
from pydantic import BaseModel, Field


class TranscriptMessage(BaseModel):
    id: str
    speaker: str
    text: str
    version: int = 1
    is_mock: bool = False


class ComposeRequest(BaseModel):
    profession: str = Field(min_length=1, max_length=150)
    level: str = "Junior"
    transcript: list[TranscriptMessage]
    scout: dict[str, Any] | None = None
    # Идентификаторы исследования и снимка Scout (AGENTS-07).
    # Передаются сквозь весь пайплайн и сохраняются вместе с картой.
    research_id: str | None = None
    snapshot_id: str | None = None
    version: int = 1


class Evidence(BaseModel):
    evidence_message_ids: list[str] = Field(default_factory=list)
    evidence_source_ids: list[str] = Field(default_factory=list)
    quotes: list[str] = Field(default_factory=list)


class MapNode(BaseModel):
    id: str
    parent_id: str | None = None
    kind: str
    title: str
    operationality: str
    evidence: Evidence
    review_status: str = "needs_review"
    is_mock: bool = False
    review_notes: list[str] = Field(default_factory=list)


# Структурированные выходы агентов (AGENTS-04 / AGENTS-05).
# Используются backend-ом для валидации ответа n8n и передачи в Synthesizer.
class PersonaDraft(BaseModel):
    role_boundaries: list[str] = Field(default_factory=list)
    functions: list[str] = Field(default_factory=list)
    hypotheses: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)


class InterviewAssertion(BaseModel):
    assertion: str
    question_id: str | None = None
    evidence_ids: list[str] = Field(default_factory=list)
    status: str = "needs_review"
