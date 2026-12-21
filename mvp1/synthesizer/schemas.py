from typing import Any
from pydantic import BaseModel, Field


class TranscriptMessage(BaseModel):
    id: str
    speaker: str
    text: str
    version: int = 1
    source_ids: list[str] = Field(default_factory=list)
    is_mock: bool = False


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
    evidence_ids: list[str] = Field(default_factory=list)
    role_boundaries: list[str] = Field(default_factory=list)
    functions: list[str] = Field(default_factory=list)
    hypotheses: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)


class InterviewAssertion(BaseModel):
    assertion: str
    question_id: str | None = None
    evidence_ids: list[str] = Field(default_factory=list)
    status: str = "needs_review"


from pydantic import model_validator


class ComposeRequest(BaseModel):
    profession: str = Field(min_length=1,max_length=150)
    level: str = "Junior"
    transcript: list[TranscriptMessage] = Field(default_factory=list)
    scout: dict[str, Any] | None = None
    research_id: str | None = Field(default=None, pattern=r"^[a-zA-Z0-9_-]{1,120}$")
    snapshot_id: str | None = None
    scout_snapshot_id: str | None = None
    version: int = Field(default=1,ge=1)
    persona: PersonaDraft | None = None
    assertions: list[InterviewAssertion] = Field(default_factory=list)
    nodes: list[dict] | None = None
    sources: list[dict] = Field(default_factory=list)
    interview: dict | None = None
    example_only: bool = False
    zun_items: list[dict] = Field(default_factory=list)
    action_zun_links: list[dict] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def accept_blueprint(cls, values):
        if not isinstance(values,dict):
            return values
        data = dict(values)
        if isinstance(data.get("nodes"),list) and "profession" not in data:
            data["profession"]=next((n.get("title") for n in data["nodes"] if isinstance(n,dict) and n.get("kind")=="profession"),None)
        if isinstance(data.get("interview"),dict):
            data.setdefault("transcript",data["interview"].get("messages",[]))
        scout=data.get("scout")
        if isinstance(scout,dict):
            prof=scout.get("profession",data.get("profession"))
            name=prof.get("name") if isinstance(prof,dict) else prof
            if not isinstance(name,str) or not name.strip() or name!=data.get("profession"):
                raise ValueError("Название профессии Scout не совпадает с запросом")
            for key in ("vacancies","forum_discussions"):
                if not isinstance(scout.get(key,[]),list) or not all(isinstance(s,dict) for s in scout.get(key,[])):
                    raise ValueError("Некорректный массив "+key)
        return data

    @model_validator(mode="after")
    def check_ids(self):
        ids=[m.id for m in self.transcript]
        if len(set(ids))!=len(ids) or any(not m.id.strip() or not m.text.strip() for m in self.transcript):
            raise ValueError("Пустые или повторяющиеся реплики")
        return self

