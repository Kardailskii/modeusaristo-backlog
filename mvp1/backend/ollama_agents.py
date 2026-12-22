"""Локальные LLM-агенты интервью на Ollama (Persona / Interviewer / Expert).

Отличия от local_agents:
- ответы не детерминированные шаблоны, а генерация qwen2.5 через Ollama;
- каждый ответ опирается только на факты снимка Scout (evidence_ids);
- контракт ответов совпадает с n8n-клиентом: {"persona": ...} / {"question": ...} /
  {"answer", "action", "evidence_ids"} + mode="ollama".
"""

import json
import os
import re

import httpx

DEFAULT_URL = "http://127.0.0.1:11434"
DEFAULT_MODEL = "qwen2.5:3b-instruct"


class OllamaError(RuntimeError):
    """Ошибка обращения к Ollama или невалидный ответ модели."""


def _url() -> str:
    return os.getenv("OLLAMA_URL", DEFAULT_URL).rstrip("/")


def model_name() -> str:
    return os.getenv("OLLAMA_MODEL", DEFAULT_MODEL)


def _timeout() -> float:
    try:
        return float(os.getenv("OLLAMA_TIMEOUT", "180"))
    except ValueError:
        return 180.0


def available() -> bool:
    try:
        response = httpx.get(f"{_url()}/api/tags", timeout=2.0)
        return response.status_code == 200
    except httpx.HTTPError:
        return False


def models() -> list[str]:
    try:
        response = httpx.get(f"{_url()}/api/tags", timeout=2.0)
        response.raise_for_status()
        return [
            item.get("name", "")
            for item in response.json().get("models", [])
            if isinstance(item, dict)
        ]
    except (httpx.HTTPError, ValueError):
        return []


def _strings(value, limit: int | None = None) -> list[str]:
    """Оставляет непустые строки без дубликатов."""
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, list):
        return []
    result = []
    seen = set()
    for item in value:
        if not isinstance(item, str):
            continue
        item = item.strip()
        key = item.casefold()
        if item and key not in seen:
            seen.add(key)
            result.append(item)
        if limit and len(result) >= limit:
            break
    return result


def _valid_ids(facts: list) -> set[str]:
    return {
        item
        for fact in facts
        for item in (fact.get("evidence_ids") or [])
        if isinstance(item, str) and item
    }


def _facts_text(facts: list, limit: int = 18, width: int = 700) -> str:
    rows = []
    for index, fact in enumerate(facts[:limit], start=1):
        fragment = " ".join(str(fact.get("fragment", "")).split())
        if len(fragment) > width:
            fragment = fragment[:width].rstrip() + "…"
        ids = ", ".join(
            str(item)
            for item in (fact.get("evidence_ids") or [])
            if isinstance(item, str)
        )
        rows.append(f"{index}. [{ids}] {fragment}")
    return "\n".join(rows) or "(нет фактов)"


def _chat(system: str, user: str, max_tokens: int = 400) -> dict:
    payload = {
        "model": model_name(),
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "format": "json",
        "stream": False,
        "options": {
            "temperature": 0,
            "num_predict": max_tokens,
            "num_ctx": 8192,
        },
    }
    try:
        with httpx.Client(timeout=_timeout()) as client:
            response = client.post(f"{_url()}/api/chat", json=payload)
            response.raise_for_status()
            data = response.json()
    except httpx.TimeoutException as exc:
        raise OllamaError(
            f"Ollama не ответила за {int(_timeout())} с (модель {model_name()}). "
            "Попробуйте ещё раз или упростите запрос."
        ) from exc
    except httpx.HTTPStatusError as exc:
        detail = exc.response.text[:300]
        raise OllamaError(
            f"Ollama вернула ошибку {exc.response.status_code} для модели "
            f"{model_name()}: {detail}. Проверьте, что модель загружена "
            f"(`ollama pull {model_name()}`)."
        ) from exc
    except httpx.RequestError as exc:
        raise OllamaError(
            f"Ollama недоступна по адресу {_url()}. Запустите `ollama serve` "
            f"и проверьте модель {model_name()}."
        ) from exc

    message = data.get("message") if isinstance(data, dict) else None
    text = message.get("content", "") if isinstance(message, dict) else ""
    text = (text or "").strip()
    if data.get("done_reason") == "length":
        raise OllamaError(
            "Ollama не уложилась в лимит токенов и обрезала ответ. "
            "Попробуйте ещё раз или уменьшите объём фактов."
        )
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text).strip()
    try:
        parsed = json.loads(text)
    except (ValueError, TypeError) as exc:
        raise OllamaError(
            "Ollama вернула некорректный JSON: " + text[:200]
        ) from exc
    if not isinstance(parsed, dict):
        raise OllamaError("Ollama вернула не JSON-объект")
    return parsed


def _first_clause(answer: str) -> str:
    """Короткая дословная фраза из ответа (для поля action)."""
    sentence = re.split(r"(?<=[.!?])\s+", answer.strip(), maxsplit=1)[0]
    sentence = sentence.strip().rstrip(".!?")
    sentence = re.sub(r"^(?:я|мы)\s+", "", sentence, flags=re.I)
    if len(sentence) > 90:
        clause = re.split(r"[,;]\s+", sentence[:120])[0]
        if 20 <= len(clause) <= 90:
            sentence = clause
        else:
            sentence = sentence[:90].rsplit(" ", 1)[0].rstrip(",;:—–-")
    return sentence.strip()


def _history_text(history: list, limit: int = 6) -> str:
    rows = []
    for item in (history or [])[-limit:]:
        if not isinstance(item, dict):
            continue
        content = str(item.get("content", "")).strip()
        if not content:
            continue
        role = str(item.get("role", ""))
        who = "Интервьюер" if role in ("user", "interviewer") else "Специалист"
        rows.append(f"{who}: {content[:400]}")
    return "\n".join(rows)


def persona(profession: str, facts: list) -> dict:
    if not facts:
        raise OllamaError(
            "В снимке нет фактов для Persona. Запустите сбор Scout или "
            "запишите интервью вручную."
        )
    valid = _valid_ids(facts)
    system = (
        "Ты — аналитик профессиональной деятельности. Строишь заземлённый "
        "профиль специалиста ТОЛЬКО по переданным фактам из источников. "
        "Не придумывай факты, навыки и статистику. Ответь строго JSON-объектом: "
        '{"functions": ["..."], "role_boundaries": ["..."], '
        '"hypotheses": ["..."], "gaps": ["..."], "evidence_ids": ["..."]}. '
        "functions — 2–4 основные трудовые функции, короткие (глагол + объект, "
        "до 9 слов), описывают, что специалист делает в целом. "
        "role_boundaries — 1–2 границы роли. hypotheses — 0–3 предположения, "
        "требующие проверки. gaps — 1–3 пробела в данных. "
        "evidence_ids — ID из квадратных скобок фактов, подтверждающие функции. "
        "Пиши по-русски."
    )
    user = (
        f"Профессия: {profession}\n\n"
        f"Факты из источников:\n{_facts_text(facts)}"
    )
    data = _chat(system, user, max_tokens=1200)
    functions = _strings(data.get("functions") or data.get("main_tasks"), 6)
    if not functions:
        raise OllamaError(
            "Ollama не предложила функции специалиста. Попробуйте ещё раз "
            "или запишите интервью вручную."
        )
    evidence_ids = [item for item in _strings(data.get("evidence_ids")) if item in valid]
    if not evidence_ids:
        evidence_ids = list(facts[0].get("evidence_ids") or [])
    draft = {
        "role": profession,
        "functions": functions,
        "role_boundaries": _strings(data.get("role_boundaries"), 4) or [profession],
        "hypotheses": _strings(data.get("hypotheses"), 5),
        "gaps": _strings(data.get("gaps"), 5),
        "evidence_ids": evidence_ids,
    }
    return {"persona": draft, "mode": "ollama", "model": model_name()}


_QUESTION_FALLBACKS = [
    "Опишите конкретный случай из вашей практики: с какими трудностями вы сталкиваетесь и как их решаете?",
    "Какие инструменты и технологии вы используете в работе и почему выбрали именно их?",
    "Как вы проверяете качество результата своей работы и по каким критериям понимаете, что всё сделано правильно?",
    "Какие ошибки или проблемы встречаются в работе чаще всего и как вы их предотвращаете?",
    "Опишите, как вы взаимодействуете с коллегами или смежными специалистами в процессе работы.",
    "Какую часть работы вы автоматизируете или хотели бы автоматизировать?",
    "Как вы документируете результаты работы или передаёте их другим специалистам?",
    "Что для вас самое сложное в работе и какие приёмы помогают с этим справляться?",
]


def question(functions: list, history: list) -> dict:
    funcs = [item.strip() for item in (functions or []) if isinstance(item, str) and item.strip()]
    asked = _asked_questions(history)
    asked_short = asked[-8:]
    history_text = _history_text(history)
    system = (
        "Ты — интервьюер-исследователь. Ведёшь короткое интервью о реальной работе специалиста. "
        "Задай ОДИН конкретный открытый вопрос на русском языке, который помогает выяснить конкретное "
        "рабочее действие, инструмент, задачу или критерий качества. Не задавай общих вопросов вроде "
        "«Какие функции вы выполняете?», «Кем ты работаешь?» или «Что входит в вашу работу?». "
        "Каждый новый вопрос должен открывать новый аспект работы: инструменты и стек, конкретный кейс, "
        "процесс, критерии качества, типичные ошибки, взаимодействие с командой, автоматизацию, документацию, оптимизацию. "
        "Не повторяй уже заданные вопросы и не задавай похожие по смыслу (то же действие другими словами). "
        'Ответь только JSON-объектом: {"question": "..."}.'
    )
    asked_block = "\n".join(f"{i + 1}. {q}" for i, q in enumerate(asked_short)) or "(пока нет)"
    user = (
        f"Функции специалиста: {'; '.join(funcs) or 'не указаны'}\n\n"
        f"Уже заданные вопросы (не повторяй и не задавай похожие):\n{asked_block}\n\n"
        f"История диалога:\n{history_text or '(пусто)'}"
    )

    def bad(candidate: str) -> bool:
        candidate = (candidate or "").strip()
        if len(candidate) < 12:
            return True
        if re.search(r"^(кем|где|что)\s+ты\s+", candidate.lower()):
            return True
        return any(_question_similar(candidate, prev) for prev in asked)

    data = _chat(system, user, max_tokens=300)
    text = data.get("question")
    text = text.strip().strip('"«»').strip() if isinstance(text, str) else ""
    if bad(text):
        retry_user = user + (
            "\n\nВАЖНО: предыдущий вопрос не подошёл — он слишком общий или похож на уже заданный. "
            "Задай вопрос о ДРУГОМ аспекте работы (например, конкретный кейс, критерии качества, типичные ошибки, "
            "взаимодействие с командой, автоматизация, документация или оптимизация), не повторяя смысл уже заданных вопросов. "
            'Ответь JSON {"question": "..."}.'
        )
        data = _chat(system, retry_user, max_tokens=300)
        text = data.get("question")
        text = text.strip().strip('"«»').strip() if isinstance(text, str) else ""
    if bad(text):
        topic = _QUESTION_FALLBACKS[len(asked) % len(_QUESTION_FALLBACKS)]
        if funcs:
            text = f"{topic} (в контексте: {funcs[len(asked) % len(funcs)]})"
        else:
            text = topic
    return {"question": text, "mode": "ollama", "model": model_name()}


def _clean_answer_text(value) -> str:
    if isinstance(value, list):
        value = " ".join(str(item) for item in value)
    if not isinstance(value, str):
        return ""
    return value.strip().strip('"«»').strip()


def _looks_like_bare_action(text: str) -> bool:
    text = (text or "").strip()
    if not text:
        return True
    words = re.findall(r"[А-Яа-яЁёA-Za-z0-9+#.-]+", text)
    if len(words) <= 7 and not re.search(r"[.!?]$", text):
        return True
    if re.match(r"^(?:[А-Яа-яЁё]+(?:ть|ться|ти))\b", text, re.I) and not re.search(
        r"\b(?:я|мы|мне|меня|мой|моя|моё|мои)\b", text, re.I
    ):
        return True
    return False


def _fallback_answer(question_text: str, facts: list, history=None) -> str:
    if not facts:
        return "В доступных источниках нет прямого ответа на этот вопрос — уточните его вручную."
    terms = _question_terms(question_text)
    previous = _assistant_answers(history)
    asks_stack = _question_asks_stack(question_text)

    def score(item):
        idx, fact = item
        fragment = str(fact.get("fragment", ""))
        low = fragment.lower()
        value = sum(1 for term in terms if term in low)
        if asks_stack and _extract_tech_terms(fragment):
            value += 2
        if previous and any(_similar_text(fragment[:400], prev) for prev in previous):
            value -= 4
        return (-value, idx)

    ranked = sorted(enumerate(facts), key=score)
    if not ranked:
        return "В доступных источниках нет прямого ответа на этот вопрос — уточните его вручную."
    fragment = " ".join(str(ranked[0][1].get("fragment", "")).split())
    if not fragment:
        return "В доступных источниках нет прямого ответа на этот вопрос — уточните его вручную."
    excerpt = fragment[:260].rstrip(" ,;:-") + ("…" if len(fragment) > 260 else "")
    return f"По описанию моего опыта: «{excerpt}»."


_TECH_TERMS = {
    "python": "Python", "pandas": "pandas", "numpy": "NumPy", "scipy": "SciPy", "sql": "SQL",
    "postgresql": "PostgreSQL", "postgres": "PostgreSQL", "mysql": "MySQL", "sqlite": "SQLite",
    "django": "Django", "fastapi": "FastAPI", "flask": "Flask", "java": "Java", "spring": "Spring",
    "kotlin": "Kotlin", "javascript": "JavaScript", "typescript": "TypeScript", "react": "React",
    "node.js": "Node.js", "nodejs": "Node.js", "docker": "Docker", "kubernetes": "Kubernetes",
    "k8s": "Kubernetes", "git": "Git", "linux": "Linux", "bash": "Bash", "airflow": "Airflow",
    "spark": "Spark", "hadoop": "Hadoop", "clickhouse": "ClickHouse", "power bi": "Power BI",
    "powerbi": "Power BI", "excel": "Excel", "pytorch": "PyTorch", "tensorflow": "TensorFlow",
    "scikit-learn": "scikit-learn", "sklearn": "scikit-learn", "ollama": "Ollama", "rest api": "REST API",
    "rest": "REST", "api": "API", "graphql": "GraphQL", "redis": "Redis", "rabbitmq": "RabbitMQ",
    "kafka": "Kafka", "terraform": "Terraform", "ansible": "Ansible", "dbt": "dbt", "tableau": "Tableau",
    "1c": "1C", "1с": "1С", "ml": "ML", "machine learning": "machine learning", "ci/cd": "CI/CD",
    "jenkins": "Jenkins", "nginx": "Nginx", "mitmproxy": "mitmproxy", "requests": "requests",
}
_TECH_RE = re.compile(
    r"(?<![A-Za-zА-Яа-яЁё0-9])(?:" + "|".join(sorted(map(re.escape, _TECH_TERMS), key=len, reverse=True)) + r")(?![A-Za-zА-Яа-яЁё0-9])",
    re.I,
)
_STOP_WORDS = set(
    "какой какие какая какие у вас у тебя вы ты ваш ваша ваши что как чем чего для это этот эта эти при или про над под без есть был была были быть мне меня мой моя мои мы я они оно он она также тоже только ещё еще уже если когда где куда от до по на за из со к о об".split()
)


def _extract_tech_terms(text: str) -> list[str]:
    found = []
    for match in _TECH_RE.finditer(text or ""):
        canonical = _TECH_TERMS.get(match.group(0).lower(), match.group(0))
        if canonical not in found:
            found.append(canonical)
    return found


def _question_terms(question: str) -> set[str]:
    return {
        word
        for word in re.findall(r"[А-Яа-яЁёA-Za-z0-9+#]{4,}", (question or "").lower())
        if word not in _STOP_WORDS
    }


def _question_asks_stack(question: str) -> bool:
    q = (question or "").lower()
    return any(
        key in q
        for key in (
            "стек", "технолог", "инструмент", "фреймворк", "библиотек",
            "язык программир", "чем польз", "что использ", "какие инструмент",
        )
    )


def _tokens(text: str) -> set:
    return {w for w in re.findall(r"[А-Яа-яЁёA-Za-z0-9+#.-]{4,}", (text or "").lower())}


def _similar_text(a: str, b: str, threshold: float = 0.5) -> bool:
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return False
    if len(ta & tb) / len(ta | tb) >= threshold:
        return True
    small, big = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    return len(small & big) / max(1, len(small)) >= 0.8


def _assistant_answers(history) -> list:
    out = []
    for item in history or []:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role") or item.get("speaker") or "").lower()
        if role in ("user", "interviewer", "system"):
            continue
        text = str(item.get("content") or item.get("text") or "").strip()
        if text:
            out.append(text)
    return out


def _asked_questions(history) -> list:
    out = []
    for item in history or []:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role") or item.get("speaker") or "").lower()
        if role not in ("user", "interviewer"):
            continue
        text = str(item.get("content") or item.get("text") or "").strip()
        if text:
            out.append(text)
    return out


def _question_similar(a: str, b: str) -> bool:
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return False
    return len(ta & tb) / max(1, min(len(ta), len(tb))) >= 0.55


def _answer_matches_question(question: str, answer_text: str, facts=None, history=None) -> bool:
    if _question_asks_stack(question):
        answer_tech = _extract_tech_terms(answer_text)
        if not answer_tech:
            return False
        if facts:
            all_tech = {
                t.lower() for fact in facts for t in _extract_tech_terms(str(fact.get("fragment", "")))
            }
            mentioned = {t.lower() for t in answer_tech}
            if len(all_tech) >= 2 and len(mentioned) < min(2, len(all_tech)):
                return False
            if len(all_tech) >= 3 and len(mentioned) < min(3, len(all_tech)):
                # стек перечислен слишком узко — попросим полнее
                return False
        return True
    terms = _question_terms(question)
    if not terms:
        return True
    answer_low = (answer_text or "").lower()
    if any(term in answer_low for term in terms):
        return True
    q_tech = _extract_tech_terms(question)
    if q_tech and any(t.lower() in answer_low for t in q_tech):
        return True
    stems = {t[:5] for t in terms if len(t) >= 5}
    return any(stem in answer_low for stem in stems)


def _relevant_facts(question: str, facts: list, limit: int = 8, history=None) -> list:
    if not facts:
        return []
    terms = _question_terms(question)
    asks_tech = _question_asks_stack(question)
    previous = _assistant_answers(history)
    prev_tech = {t.lower() for prev in previous for t in _extract_tech_terms(prev)}

    def score(fact: dict) -> int:
        fragment = str(fact.get("fragment", ""))
        low = fragment.lower()
        value = sum(1 for term in terms if term in low)
        techs = _extract_tech_terms(fragment)
        if asks_tech and techs:
            value += 2 + 2 * len({t.lower() for t in techs if t.lower() not in prev_tech})
        if previous and any(_similar_text(fragment[:400], prev) for prev in previous):
            value -= 5
        return value

    ranked = sorted(enumerate(facts), key=lambda pair: (-score(pair[1]), pair[0]))
    positive = [fact for _, fact in ranked if score(fact) > 0]
    if positive:
        return positive[:limit]
    return [fact for _, fact in ranked[:limit]]


def _tech_stack_answer(facts: list, previous=None) -> str:
    terms = []
    for fact in facts:
        for term in _extract_tech_terms(str(fact.get("fragment", ""))):
            if term not in terms:
                terms.append(term)
    if not terms:
        return ""
    prev_text = " ".join(previous or []).lower()
    fresh = [t for t in terms if t.lower() not in prev_text]
    chosen = fresh if fresh else terms
    listed = ", ".join(chosen[:10])
    prefix = (
        "Помимо уже сказанного, в описании моего опыта упоминаются"
        if fresh and prev_text
        else "В описании моего опыта упоминаются"
    )
    return f"{prefix}: {listed}."


def _facts_evidence_for(text: str, facts: list, valid: set[str], items=None) -> list[str]:
    evidence_ids = [item for item in _strings(items) if item in valid]
    if evidence_ids:
        return evidence_ids
    if not facts:
        return []
    terms = set(re.findall(r"[\w+#]{4,}", (text or "").lower()))
    best = max(
        facts,
        key=lambda fact: len(
            terms.intersection(re.findall(r"[\w+#]{4,}", str(fact.get("fragment", "")).lower()))
        ),
    )
    return list(best.get("evidence_ids") or [])


def answer(question_text: str, facts: list, history: list, persona_data: dict | None = None) -> dict:
    if not facts:
        raise OllamaError("В снимке нет фактов для ответа Expert. Запишите ответ вручную.")
    valid = _valid_ids(facts)
    persona_data = persona_data if isinstance(persona_data, dict) else {}
    functions = _strings(persona_data.get("functions") or persona_data.get("main_tasks"), 4)
    history_text = _history_text(history)
    previous = _assistant_answers(history)
    relevant = _relevant_facts(question_text, facts, limit=8, history=history)
    asks_stack = _question_asks_stack(question_text)
    all_tech = []
    for fact in facts:
        for term in _extract_tech_terms(str(fact.get("fragment", ""))):
            if term not in all_tech:
                all_tech.append(term)
    system = (
        "Ты — специалист-практик, отвечаешь на вопросы интервьюера от первого лица. "
        "Главное правило: ОТВЕТЬ ИМЕННО НА ВОПРОС, а не рассказывай о профессии вообще. "
        "Сначала пойми, что спрашивают (о фреймворках, инструментах, задачах, процессе, "
        "трудностях, критериях качества и т. п.), и ответь прямо. "
        "Опирайся ТОЛЬКО на факты из источников, не выдумывай. Если в фактах нет прямого ответа, "
        "скажи об этом и приведи ближайшие по смыслу сведения из фактов. "
        "Не повторяй уже данные ответы и не цитируй один и тот же факт: отвечай на новый вопрос по существу, "
        "используй новые сведения из фактов, если они есть. "
        "Не подменяй заданный вопрос другим фактом: если спрашивают про стек технологий, перечисли конкретные технологии из фактов. "
        "Ответ — 2–3 полных предложения простым разговорным русским от первого лица («Я …»). "
        "Если вопрос про технологии/фреймворки/инструменты — назови конкретные названия из фактов "
        "(Python, Django, FastAPI, PostgreSQL, Docker, Git и т. п.), не заменяй ответ общей фразой. "
        "Не отвечай инфинитивом («Разрабатывать…») и не копируй фрагмент вакансии целиком. "
        "Поле action — короткая фраза-действие (2–8 слов) из текста ответа или пустая строка. "
        "action не должен быть равен answer и не должен быть инфинитивом. "
        'Ответ — JSON: {"answer": "...", "action": "...", "evidence_ids": ["..."]}. '
        "evidence_ids — ID из квадратных скобок фактов, на которые опирается ответ. "
        "Пример: вопрос «Какими фреймворками вы пользуетесь?» → "
        '{"answer": "Я разрабатываю сервисы на Python с использованием Django и FastAPI, данные храню в PostgreSQL.", '
        '"action": "разрабатываю сервисы на Django и FastAPI", "evidence_ids": ["..."]}.'
    )
    prev_block = "\n".join(f"- {ans[:400]}" for ans in previous[-4:]) or "(нет)"
    user = (
        f"Вопрос интервьюера: {question_text}\n\n"
        f"Функции специалиста: {'; '.join(functions) or 'не указаны'}\n\n"
        f"Факты из источников:\n{_facts_text(relevant, limit=8, width=650)}\n\n"
        f"Предыдущие ответы специалиста (не повторяй их):\n{prev_block}\n\n"
        f"Предыдущие реплики:\n{history_text or '(нет)'}\n\n"
        "Ответь именно на этот вопрос интервьюера."
    )

    def problems(candidate: str) -> bool:
        if not candidate or _looks_like_bare_action(candidate):
            return True
        if not _answer_matches_question(question_text, candidate, facts=facts, history=history):
            return True
        if any(_similar_text(candidate, prev) for prev in previous):
            return True
        return False

    data = _chat(system, user, max_tokens=900)
    text = _clean_answer_text(data.get("answer"))
    if problems(text):
        tech_hint = ""
        if asks_stack and all_tech:
            tech_hint = (
                " В фактах упоминаются технологии: " + ", ".join(all_tech[:12])
                + " — назови их в ответе (желательно не только уже сказанные)."
            )
        prev_short = "; ".join(ans[:180] for ans in previous[-3:]) or "нет"
        retry_user = (
            user + "\n\nВАЖНО: предыдущий ответ не подошёл — он повторяет уже сказанное, не отвечает по существу "
            "на заданный вопрос интервьюера или похож на голый инфинитив. "
            "Не подменяй вопрос другим фактом и не повторяй прошлые ответы: " + prev_short + ". "
            "Ответь от первого лица 1–3 полными предложениями ИМЕННО на заданный вопрос, используя новые сведения и названия инструментов из фактов."
            + tech_hint + ' Верни JSON {"answer": "...", "action": "...", "evidence_ids": ["..."]}.'
        )
        data = _chat(system, retry_user, max_tokens=900)
        text = _clean_answer_text(data.get("answer"))
    if asks_stack:
        text_tech = _extract_tech_terms(text)
        if not text_tech or (all_tech and len({t.lower() for t in text_tech}) < min(2, len(set(t.lower() for t in all_tech)))):
            stack_answer = _tech_stack_answer(facts, previous)
            if stack_answer:
                text = stack_answer
    elif problems(text) and not _looks_like_bare_action(text):
        fallback = _fallback_answer(question_text, relevant or facts, history)
        if fallback and not fallback.startswith("В доступных источниках"):
            text = fallback
    if _looks_like_bare_action(text):
        fallback = _fallback_answer(question_text, relevant or facts, history)
        if fallback and not fallback.startswith("В доступных источниках") and not any(_similar_text(fallback, prev) for prev in previous):
            text = fallback
        else:
            raise OllamaError("Ollama не ответила на вопрос по существу. Попробуйте переформулировать вопрос или введите ответ вручную.")
    action_raw = data.get("action") if isinstance(data, dict) else ""
    action = action_raw.strip() if isinstance(action_raw, str) else ""
    if action and action.lower() == text.lower():
        action = ""
    if action and action not in text:
        position = text.lower().find(action.lower())
        if position >= 0:
            action = text[position:position + len(action)]
        else:
            action = ""
    if not action:
        candidate = _first_clause(text)
        words = candidate.split()
        if candidate and candidate.lower() != text.lower() and 1 < len(words) <= 9 and not any(candidate.lower() in prev.lower() for prev in previous):
            action = candidate
    evidence_ids = _facts_evidence_for(text, facts, valid, data.get("evidence_ids") if isinstance(data, dict) else None)
    if asks_stack and (not evidence_ids or text.startswith("В описании моего опыта упоминаются") or text.startswith("Помимо уже сказанного")):
        tech_evidence = []
        for fact in facts:
            if _extract_tech_terms(str(fact.get("fragment", ""))):
                for eid in fact.get("evidence_ids") or []:
                    if eid in valid and eid not in tech_evidence:
                        tech_evidence.append(eid)
                if len(tech_evidence) >= 3:
                    break
        if tech_evidence:
            evidence_ids = tech_evidence[:3]
    return {"answer": text, "action": action, "evidence_ids": evidence_ids, "mode": "ollama", "model": model_name()}


def suggest_zun(
    action_title: str,
    facts: list,
    action_context: str = "",
    expected_result: str = "",
    persona_data: dict | None = None,
) -> dict:
    facts = facts or []
    valid = _valid_ids(facts)
    persona_data = persona_data if isinstance(persona_data, dict) else {}
    functions = _strings(persona_data.get("functions") or persona_data.get("main_tasks"), 4)
    system = (
        "Ты — методист-аналитик профессиональной деятельности. По действию и фактам из источников "
        "предложи 2–4 элемента ЗУН (знания, умения, навыки), необходимые для выполнения этого действия. "
        "Опирайся только на факты и описание действия, не выдумывай стандарты и сертификации. "
        "Если факты из источников отсутствуют, опирайся на название действия, его контекст и ответ интервью. "
        "Для каждого элемента укажи: kind (строго \"knowledge\", \"ability\" или \"skill\"), "
        "description (короткая формулировка до 110 символов; для knowledge — «Знание …», для ability — «Умение …», "
        "для skill — «Навык …»), rationale (зачем это нужно именно для действия, 1 предложение), "
        "assessment (конкретный способ проверки/демонстрации, 1 предложение), evidence_ids (ID из квадратных скобок фактов). "
        "Сделай 1 знание, 1 умение и 1–2 навыка, если данных достаточно. "
        'Ответ — JSON: {"items": [{"kind": "knowledge", "description": "...", "rationale": "...", "assessment": "...", "evidence_ids": ["..."]}]}.'
    )
    user = (
        f"Действие: {action_title}\n"
        f"Контекст действия: {action_context or 'не указан'}\n"
        f"Ожидаемый результат: {expected_result or 'не указан'}\n"
        f"Функции специалиста: {'; '.join(functions) or 'не указаны'}\n\n"
        f"Факты из источников:\n{_facts_text(facts, limit=12, width=600)}"
    )
    data = _chat(system, user, max_tokens=1200)
    items = data.get("items")
    if not isinstance(items, list):
        raise OllamaError("Ollama не вернула список ЗУН")
    out = []
    seen = set()
    kinds = {"knowledge", "ability", "skill"}
    for raw in items:
        if not isinstance(raw, dict):
            continue
        kind = str(raw.get("kind") or "").strip().lower()
        if kind not in kinds:
            continue
        description = str(raw.get("description") or "").strip()
        rationale = str(raw.get("rationale") or "").strip()
        assessment = str(raw.get("assessment") or "").strip()
        if 5 <= len(description) <= 240 and len(rationale) >= 5 and len(assessment) >= 5:
            key = (kind, description.casefold())
            if key in seen:
                continue
            seen.add(key)
            ids = _facts_evidence_for(description + " " + action_title, facts, valid, raw.get("evidence_ids"))
            out.append({
                "kind": kind,
                "description": description,
                "rationale": rationale,
                "assessment": assessment,
                "evidence_ids": ids,
            })
        if len(out) >= 5:
            break
    if not out:
        raise OllamaError("Ollama не предложила корректных ЗУН. Попробуйте ещё раз или добавьте вручную.")
    return {"suggestions": out, "mode": "ollama", "model": model_name()}


def suggest_profession(name: str) -> dict:
    clean = " ".join(str(name or "").split())
    if len(clean) < 2:
        raise OllamaError("Укажите название профессии")
    system = (
        "Ты — аналитик рынка труда и методист. По названию профессии подбери:\n"
        "1) queries — 2–5 поисковых запросов для поиска вакансий на русском и английском языке: "
        "само название профессии и его распространённые синонимы (например, для DevOps Engineer — "
        "«DevOps инженер», «DevOps Engineer», «Инженер DevOps»);\n"
        "2) tags — 2–6 коротких тегов для сайта вопросов qna.habr.com: только латиница, строчные буквы, "
        "без символа #. Используй ТОЛЬКО реально существующие на qna.habr.com теги, например: "
        "python, django, fastapi, java, spring, sql, pandas, linux, javascript, html, css, php, "
        "selenium, playwright, devops. Не придумывай теги вроде testing, automation, qa, unittest, csharp — их на сайте нет.\n"
        "Выбирай теги по смыслу профессии.\n"
        'Ответь только JSON-объектом: {"queries": ["..."], "tags": ["..."]}.'
    )
    user = f"Профессия: {clean}"
    data = _chat(system, user, max_tokens=500)
    raw_queries = _strings(data.get("queries"), 6)
    queries = []
    seen_queries = set()
    for item in raw_queries:
        words = item.split()
        if any(re.search(r"[A-Za-z]", word) and re.search(r"[А-Яа-яЁё]", word) for word in words):
            continue
        if item.casefold() not in seen_queries:
            seen_queries.add(item.casefold())
            queries.append(item)
    if not any(q.casefold() == clean.casefold() for q in queries):
        queries.insert(0, clean)
    tags = []
    for item in _strings(data.get("tags"), 10):
        tag = re.sub(r"[^a-z0-9-]+", "-", item.strip().lstrip("#").lower()).strip("-")
        if 2 <= len(tag) <= 30 and tag not in tags:
            tags.append(tag)
    try:
        from Boyscout.professions import filter_habr_tags
        tags = filter_habr_tags(tags, clean)
    except Exception:
        if not tags:
            tags = ["python"]
    if not queries:
        queries = [clean]
    if not tags:
        raise OllamaError("Ollama не подобрала теги для профессии")
    return {"queries": queries, "tags": tags[:6], "mode": "ollama", "model": model_name()}
