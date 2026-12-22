"""Deterministic extractive interview for offline use. Never invent professional experience."""
import re
from fastapi import HTTPException


def excerpts(facts):
    rows=[]
    for f in facts:
        for part in re.split(r"[;\n•]",f["fragment"]):
            part=part.strip(" \t-.")
            if 12<=len(part)<=155 and re.match(r"^(?:[А-Яа-яё]+ть\b|Разработка\b|Автоматизация\b|Создание\b|Поддержка\b|Тестирование\b)",part,re.I):
                rows.append((part,f))
    rows.sort(key=lambda pair:not re.match(r"^[А-Яа-яё]+ть\b",pair[0],re.I))
    return rows


def persona(profession,facts):
    rows=excerpts(facts)
    if not rows:
        raise HTTPException(422,"В источниках нет конкретных обязанностей. Запишите интервью вручную.")
    first=rows[0][0]
    function="Разработка и сопровождение ПО" if "код" in first.lower() else first
    return {"role":profession,"main_tasks":[function],"gaps":["Уточнить критерии качества у специалиста"],
            "evidence_ids":rows[0][1]["evidence_ids"],"mode":"extractive"}


def question(functions,history):
    area=functions[0] if functions else "основная функция"
    prefix="Какое ещё действие" if history else "Какое конкретное действие"
    return {"question":f"{prefix} входит в вашу работу по направлению «{area}»?","mode":"extractive"}


def answer(question,facts,history):
    rows=excerpts(facts)
    terms=set(re.findall(r"[\w+#]{4,}",question.lower()))
    rows.sort(key=lambda p:-len(terms.intersection(re.findall(r"[\w+#]{4,}",p[0].lower()))))
    for part,f in rows:
        if any(part in m.get("content","") for m in history):
            continue
        return {"answer":"В описании работы указано: «"+part+"».","action":part,
                "evidence_ids":f["evidence_ids"],"mode":"extractive"}
    raise HTTPException(422,"Нет новых действий с подтверждением. Уточните ответ вручную.")


def suggest_zun(action_title, action_context="", expected_result="", facts=None):
    facts = facts or []
    evidence_ids = []
    terms = set(re.findall(r"[\w+#]{4,}", (action_title or "").lower()))
    if facts:
        best = max(
            facts,
            key=lambda f: len(terms.intersection(re.findall(r"[\w+#]{4,}", str(f.get("fragment", "")).lower()))),
        )
        evidence_ids = list(best.get("evidence_ids") or [])
    action = " ".join(str(action_title or "действие").split())
    short = action if len(action) <= 90 else action[:87].rstrip() + "…"
    return {
        "suggestions": [
            {
                "kind": "knowledge",
                "description": f"Знание предметной области и требований к действию «{short}»",
                "rationale": "Без понимания требований и правил сложно выполнить действие корректно.",
                "assessment": "Ответить на вопросы по требованиям и разобрать пример выполнения действия.",
                "evidence_ids": evidence_ids,
            },
            {
                "kind": "ability",
                "description": f"Умение выполнять действие «{short}» по согласованным правилам",
                "rationale": "Действие выполняется по шагам и требует применения правил на практике.",
                "assessment": "Выполнить действие на рабочем примере и сверить результат с критериями.",
                "evidence_ids": evidence_ids,
            },
            {
                "kind": "skill",
                "description": f"Навык устойчиво выполнять действие «{short}» и проверять результат",
                "rationale": "Нужна повторяемая практика и самопроверка качества результата.",
                "assessment": "Продемонстрировать действие в реальной ситуации и объяснить проверку результата.",
                "evidence_ids": evidence_ids,
            },
        ],
        "mode": "extractive",
    }
