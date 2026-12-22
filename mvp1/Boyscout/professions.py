"""Profession profiles shared by Scout parsers (built-in and user-added)."""

import json
from pathlib import Path

DATA_FILE = Path(__file__).resolve().parent / "data" / "professions.json"

BASE_PROFILES = {
    "Python Developer": {
        "queries": ["Python разработчик", "Программист Python", "Python Developer"],
        "tags": ["python", "django", "fastapi"],
    },
    "Java Developer": {
        "queries": ["Java разработчик", "Программист Java", "Java Developer"],
        "tags": ["java", "spring"],
    },
    "Data Analyst": {
        "queries": ["Аналитик данных", "Data Analyst", "SQL аналитик"],
        "tags": ["sql", "pandas"],
    },
}

queries_by_profession = dict(BASE_PROFILES)
queries_by_profession = {
    name: list(profile["queries"]) for name, profile in BASE_PROFILES.items()
}
tags_by_profession = {
    name: list(profile["tags"]) for name, profile in BASE_PROFILES.items()
}
_BUILTIN = set(BASE_PROFILES)


def _normalize(name):
    return " ".join(
        str(name or "").casefold().replace("-", " ").replace("_", " ").replace("ё", "е").split()
    )


def _load_custom():
    if not DATA_FILE.exists():
        return {}
    try:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    result = {}
    if not isinstance(data, dict):
        return {}
    for name, profile in data.items():
        if not isinstance(name, str) or not isinstance(profile, dict):
            continue
        queries = [str(x).strip() for x in (profile.get("queries") or []) if str(x).strip()]
        tags = [str(x).strip().lstrip("#").lower() for x in (profile.get("tags") or []) if str(x).strip()]
        if name.strip() and queries and tags:
            result[name.strip()] = {"queries": queries, "tags": tags}
    return result


def _merge_custom():
    for name, profile in _load_custom().items():
        if name in BASE_PROFILES:
            continue
        queries_by_profession.setdefault(name, list(profile["queries"]))
        tags_by_profession.setdefault(name, list(profile["tags"]))


_merge_custom()


def canonical_profession(name):
    key = _normalize(name)
    for profession, queries in queries_by_profession.items():
        options = {_normalize(item) for item in queries}
        options.add(_normalize(profession))
        if key in options:
            return profession
    raise ValueError(f"Профессия пока не поддерживается: {name}")


def is_supported(name):
    try:
        canonical_profession(name)
        return True
    except ValueError:
        return False


def profiles():
    return [
        {
            "name": name,
            "queries": list(queries_by_profession[name]),
            "tags": list(tags_by_profession.get(name, [])),
            "builtin": name in _BUILTIN,
        }
        for name in queries_by_profession
    ]


KNOWN_HABR_TAGS = {
    "python", "django", "fastapi", "java", "spring", "sql", "pandas", "linux",
    "android", "mysql", "google", "git", "cpp", "google-chrome", "ajax",
    "javascript", "html", "css", "php", "selenium", "playwright", "devops",
}


def fallback_habr_tags(profession):
    lowered = _normalize(profession)
    rules = [
        (("c#", "csharp", ".net", "тестир", "testing", "qa", "автоматиз"), ["selenium", "playwright"]),
        (("devops", "девопс", "linux", "администратор"), ["devops", "linux"]),
        (("data", "аналит", "analyst", "sql"), ["sql", "pandas"]),
        (("python", "питон", "пайтон"), ["python", "django"]),
        (("java", "джава"), ["java", "spring"]),
        (("frontend", "фронтенд", "web", "верстк"), ["javascript", "html"]),
        (("backend", "бэкенд", "api"), ["python", "linux"]),
    ]
    for triggers, tags in rules:
        if any(trigger in lowered for trigger in triggers):
            return list(tags)
    return ["python"]


def filter_habr_tags(tags, profession=""):
    fallback = fallback_habr_tags(profession)
    if fallback != ["python"]:
        return fallback[:6]
    cleaned = []
    for item in tags or []:
        tag = str(item).strip().lstrip("#").lower()
        if tag in KNOWN_HABR_TAGS and tag not in cleaned:
            cleaned.append(tag)
    return (cleaned or fallback)[:6]

def suggest_profile(name):
    clean_name = " ".join(str(name or "").strip().split())
    if len(clean_name) < 2 or len(clean_name) > 80:
        raise ValueError("Название профессии должно быть от 2 до 80 символов")
    lowered = _normalize(clean_name)
    cleaned = lowered
    for ch in ".,;:!?()[]{}/\\|_+":
        cleaned = cleaned.replace(ch, " ")
    words = [word for word in cleaned.split() if len(word) >= 2]
    latin_words = [word for word in words if all(("a" <= c <= "z") or c.isdigit() for c in word)]
    cyr = any(("а" <= c <= "я") or c == "ё" for c in lowered)
    rules = [
        (("devops", "dev ops", "девопс"), ["devops", "linux", "docker"], ["DevOps инженер"]),
        (("python", "питон", "пайтон"), ["python", "django", "fastapi"], ["Python разработчик"]),
        (("java", "джава"), ["java", "spring"], ["Java разработчик"]),
        (("data engineer", "дата инженер", "инженер данных"), ["data", "sql", "python"], ["Инженер данных"]),
        (("системный аналитик", "system analyst"), ["analytics", "sql", "bpmn"], ["Системный аналитик"]),
        (("аналитик", "analyst", "анализ данных"), ["sql", "pandas"], ["Аналитик данных"]),
        (("qa", "тестировщик", "тестирование", "testing"), ["qa", "testing"], ["Тестировщик"]),
        (("frontend", "фронтенд", "front-end", "верстк"), ["javascript", "react"], []),
        (("backend", "бэкенд", "back-end"), ["python", "api", "backend"], []),
        (("product", "продакт", "продукт"), ["product", "management"], []),
        (("design", "дизайн"), ["design", "ui"], []),
        (("marketing", "маркетинг"), ["marketing", "seo"], []),
        (("hr", "рекрутер", "recruit"), ["hr", "recruiting"], []),
        (("бухгалтер", "account"), ["accounting", "1c"], ["Бухгалтер"]),
        (("1с", "1c"), ["1c"], []),
        (("android", "ios", "mobile", "мобильн"), ["android", "ios"], []),
        (("machine learning", "машинное обучение", "data science"), ["machine-learning", "python", "ml"], []),
        (("security", "безопасност", "infosec"), ["security", "linux"], []),
        (("linux", "системный администратор", "sysadmin"), ["linux", "devops"], []),
        (("sql", "базы данных", "database"), ["sql", "database"], []),
        (("инженер", "engineer"), ["engineering"], []),
        (("разработчик", "developer"), ["development"], []),
        (("менеджер", "manager"), ["management"], []),
        (("врач", "медицин", "doctor"), ["medicine", "health"], []),
        (("учитель", "преподаватель", "teacher"), ["education"], []),
        (("юрист", "lawyer", "legal"), ["law"], []),
        (("повар", "cook", "chef"), ["cooking"], []),
        (("продавец", "sales"), ["sales"], []),
        (("логист", "logistic"), ["logistics"], []),
    ]
    tags = []
    queries_extra = []
    for triggers, tag_list, query_list in rules:
        if any(trigger in lowered for trigger in triggers):
            for tag in tag_list:
                if tag not in tags:
                    tags.append(tag)
            if not cyr:
                for query in query_list:
                    if query not in queries_extra:
                        queries_extra.append(query)
            elif not latin_words and query_list and "аналитик" in lowered:
                pass
    for word in latin_words:
        if word not in tags and len(word) >= 3:
            tags.append(word)
    if not tags:
        slug = "".join(ch if ch.isascii() and ch.isalnum() else "-" for ch in lowered).strip("-")
        tags = [slug[:30]] if slug else ["profession"]
    queries = [clean_name]
    for query in queries_extra + latin_words:
        if query.lower() != clean_name.lower() and query not in queries:
            queries.append(query)
    return {"name": clean_name, "queries": queries[:5], "tags": filter_habr_tags(tags, clean_name)}


def register_profession(name, queries, tags):
    clean_name = " ".join(str(name or "").strip().split())
    if len(clean_name) < 2 or len(clean_name) > 80:
        raise ValueError("Название профессии должно быть от 2 до 80 символов")
    clean_queries = [str(item).strip() for item in (queries or []) if str(item).strip()]
    clean_tags = [str(item).strip().lstrip("#").lower() for item in (tags or []) if str(item).strip()]
    if not clean_queries or not clean_tags:
        guessed = suggest_profile(clean_name)
        if not clean_queries:
            clean_queries = guessed["queries"]
        if not clean_tags:
            clean_tags = guessed["tags"]
    if not clean_tags:
        raise ValueError("Не удалось подобрать теги Habr Q&A — укажите хотя бы один вручную")
    key = _normalize(clean_name)
    for existing in queries_by_profession:
        if _normalize(existing) == key:
            raise ValueError(f"Профессия уже существует: {existing}")
    custom = _load_custom()
    custom[clean_name] = {"queries": clean_queries, "tags": clean_tags}
    try:
        DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
        DATA_FILE.write_text(json.dumps(custom, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError as exc:
        raise RuntimeError(f"Не удалось сохранить профессию: {exc}") from exc
    queries_by_profession[clean_name] = list(clean_queries)
    tags_by_profession[clean_name] = list(clean_tags)
    return {"name": clean_name, "queries": clean_queries, "tags": clean_tags, "builtin": False}
