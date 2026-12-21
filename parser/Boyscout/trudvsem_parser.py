import json
import os
import re
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import requests


professions = {
    "Python Developer": ["Python разработчик", "Программист Python", "Python Developer"],
    "Java Developer": ["Java разработчик", "Программист Java", "Java Developer"],
    "Data Analyst": ["Аналитик данных", "Data Analyst", "SQL аналитик"],
}

API_URL = "https://opendata.trudvsem.ru/api/v1/vacancies"
MAX_PAGES = 3
PAGE_SIZE = 100
REQUEST_DELAY = 1
DATA_DIR = Path(__file__).resolve().parent / "data"
HEADERS = {"User-Agent": "ModeusAristoBoyScout/1.0", "Accept": "application/json"}


def clean(value):
    if value is None:
        return ""
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False)
    text = str(value)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()

SKILLS = {
    "Python": ["python"],
    "Java": ["java"],
    "Django": ["django"],
    "FastAPI": ["fastapi"],
    "Flask": ["flask"],
    "Spring": ["spring"],
    "SQL": ["sql"],
    "PostgreSQL": ["postgresql", "postgres"],
    "MySQL": ["mysql"],
    "Redis": ["redis"],
    "RabbitMQ": ["rabbitmq"],
    "Docker": ["docker"],
    "Kubernetes": ["kubernetes", "k8s"],
    "Git": ["git"],
    "GitLab CI": ["gitlab-ci", "gitlab ci"],
    "Linux": ["linux"],
    "Pandas": ["pandas"],
    "NumPy": ["numpy"],
    "Power BI": ["power bi"],
    "Excel": ["excel"],
    "aiohttp": ["aiohttp"],
    "dramatiq": ["dramatiq"],
    "APScheduler": ["apscheduler"],
}


_PATTERNS = {
    name: re.compile(r"(?<![a-zа-яё0-9])(?:" + "|".join(map(re.escape, terms)) + r")(?![a-zа-яё0-9])", re.I)
    for name, terms in SKILLS.items()
}


def extract_skills(text):
    return [name for name, pattern in _PATTERNS.items() if pattern.search(text)]


def canonical_profession(name):
    key = " ".join(str(name or "").casefold().replace("-", " ").replace("_", " ").split())
    for profession, queries in professions.items():
        if key in {q.casefold() for q in queries}:
            return profession
    raise ValueError(f"Профессия пока не поддерживается: {name}")


class PageError(RuntimeError):
    def __init__(self, params, reason):
        self.params = params
        self.url = requests.Request("GET", API_URL, params=params).prepare().url
        super().__init__(f"trudvsem {self.url} — {reason}")


def fetch_vacancies(query, offset=0, limit=PAGE_SIZE, *, session=None, raw_path=None):
    params = {"text": query, "offset": offset, "limit": limit}
    for attempt in range(1, 4):
        try:
            response = (session or requests).get(
                API_URL, params=params, headers=HEADERS, timeout=(10, 40)
            )
            response.raise_for_status()
            data = response.json()
            if not isinstance(data, dict) or str(data.get("status", "200")) != "200":
                raise ValueError("неуспешный статус API")
            results = data.get("results")
            items = results.get("vacancies") if isinstance(results, dict) else None
            if not isinstance(items, list):
                raise ValueError("нет массива results.vacancies")
            if raw_path:
                atomic_json(raw_path, {"params": params, "response": data})
            return items
        except (requests.RequestException, ValueError) as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            retry = isinstance(exc, (requests.Timeout, requests.ConnectionError))
            retry = retry or status in (429, 500, 502, 503, 504)
            failure = PageError(params, f"{type(exc).__name__}: {exc}")
            if not retry or attempt == 3:
                raise failure from exc
            delay = 2 ** attempt
            if status == 429:
                wait = exc.response.headers.get("Retry-After", "")
                if not wait.isdecimal() or int(wait) > 60:
                    raise failure from exc
                delay = max(delay, int(wait))
            print(f"{failure}. Повтор через {delay} с")
            time.sleep(delay)


def normalize_vacancy(item, profession):
    """
    Преобразует вакансию из API «Работы России»
    в единый формат для Scout.
    """

    vacancy = item.get("vacancy") if isinstance(item, dict) else None

    if not isinstance(vacancy, dict):
        return None

    # 1. Получаем основные данные

    vacancy_id = vacancy.get("id")

    company = vacancy.get("company") or {}
    if not isinstance(company, dict):
        company = {}

    region = vacancy.get("region") or {}
    if not isinstance(region, dict):
        region = {}

    title = clean(vacancy.get("job-name"))
    if not title:
        return None

    external_id = (
        clean(vacancy_id)
        if vacancy_id is not None
        else clean(vacancy.get("vac_url"))
    )
    requirements = vacancy.get("requirement") or {}
    if isinstance(requirements, str):
        try:
            requirements = json.loads(requirements)
        except json.JSONDecodeError:
            requirements = {"text": requirements}
    if not isinstance(requirements, dict):
        requirements = {"text": clean(requirements)}
    responsibilities = clean(
        vacancy.get("duty")
    )
    description = clean(
        vacancy.get("description")
    )
    skills_text = " ".join([
        title,
        responsibilities,
        description,
        clean(requirements)
    ])
    skills = extract_skills(skills_text)
    experience = requirements.get("experience")
    result = {
        "id": external_id,
        "platform_id": vacancy_id,
        "raw_source": vacancy,
        "profession": profession,
        "name": title,
        "company": clean(company.get("name")),
        "region": clean(region.get("name")),
        "experience": experience,
        "schedule": clean(vacancy.get("schedule")),
        "employment": clean(vacancy.get("employment")),
        "requirements": requirements,
        "responsibilities": responsibilities,
        "description": description,
        "skills": skills,
        "url": vacancy.get("vac_url"),
        "published_at": vacancy.get("creation-date"),
        "source": "trudvsem",
        "is_mock": False,
        "collected_at": datetime.now(timezone.utc).isoformat(),
    }

    return result

def is_relevant_vacancy(vacancy, profession):
    title = vacancy.get("name", "").lower()

    if profession == "Python Developer":
        return (
            "python" in title
            or "питон" in title
        )

    elif profession == "Java Developer":
        return (
            bool(re.search(r"\bjava\b", title))
            and "javascript" not in title
        )

    elif profession == "Data Analyst":
        return (
            "аналитик данных" in title
            or "data analyst" in title
            or "sql аналитик" in title
            or "sql-аналитик" in title
        )

    return False

def iter_pages(session, profession, query, collected, *, max_pages, page_size,
               limit=None, start=0, raw_dir=None, delay=REQUEST_DELAY):
    """Добавляет только новые записи. Номер страницы сохраняется после успешной записи."""
    # offset в API обозначает номер страницы, отсчёт с нуля.
    for page in range(start, max_pages):
        if limit is not None and len(collected) >= limit:
            return
        if page > start:
            time.sleep(delay)
        raw_path = raw_dir / f"{page}.json" if raw_dir else None
        items = fetch_vacancies(query, page, page_size, session=session, raw_path=raw_path)
        added = []
        for item in items:
            # Отсеиваем дубли и чужие должности до дорогостоящего поиска навыков.
            raw = item.get("vacancy") if isinstance(item, dict) else None
            if not isinstance(raw, dict) or not is_relevant_vacancy({"name": clean(raw.get("job-name"))}, profession):
                continue
            if raw.get("id") and f"trudvsem:{raw['id']}" in collected:
                continue
            vacancy = normalize_vacancy(item, profession)
            if not vacancy or not vacancy["id"]:
                continue
            key = f"trudvsem:{vacancy['id']}"
            if key not in collected:
                collected[key] = vacancy
                added.append(vacancy)
                if limit is not None and len(collected) >= limit:
                    break
        yield page, added
        if len(items) < page_size:
            return


def collect_profession(profession, queries, *, limit=None, max_pages=MAX_PAGES,
                       page_size=PAGE_SIZE, raw_dir=None):
    collected = {}
    with requests.Session() as session:
        for index, query in enumerate(queries):
            folder = raw_dir / str(index) if raw_dir else None
            for _ in iter_pages(session, profession, query, collected, limit=limit,
                                max_pages=max_pages, page_size=page_size, raw_dir=folder):
                if limit is not None and len(collected) >= limit:
                    return list(collected.values())
    return list(collected.values())


def search_vacancies(profession, limit=10, max_pages=MAX_PAGES, *, raw_dir=None):
    profession = canonical_profession(profession)
    return collect_profession(profession, professions[profession], limit=limit,
                              max_pages=max_pages, raw_dir=raw_dir)


def atomic_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf-8") as file:
        temporary = Path(file.name)
    try:
        with temporary.open("w", encoding="utf-8") as file:
            json.dump(data, file, ensure_ascii=False, indent=2)
            file.flush()
            os.fsync(file.fileno())
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def save_to_json(data):
    prefix = "partial_trudvsem" if data.get("collection_complete") is False else "trudvsem"
    path = DATA_DIR / f"{prefix}_{datetime.now():%Y-%m-%d}.json"
    atomic_json(path, data)
    print(f"Данные сохранены в {path}")


def main():
    rows = []
    for profession, queries in professions.items():
        rows.extend(collect_profession(profession, queries, raw_dir=DATA_DIR / "raw" / "trudvsem" / profession))
    save_to_json({
        "source": "trudvsem", "collected_at": datetime.now(timezone.utc).isoformat(),
        "professions": list(professions), "total": len(rows), "vacancies": rows,
    })
    print(f"Всего вакансий: {len(rows)}")


if __name__ == "__main__":
    main()
