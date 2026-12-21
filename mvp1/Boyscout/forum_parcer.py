
import calendar
import json
import re
import time

from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urljoin, urlparse
from html import unescape
import feedparser
import requests
from bs4 import BeautifulSoup


BASE_URL = "https://qna.habr.com"


DATA_DIR = Path(__file__).resolve().parent / "data"

MAX_AGE_DAYS = 365

PROFESSIONS = {
    "Python Developer": [
        "python",
        "django",
        "fastapi"
    ],
    "Java Developer": [
        "java",
        "spring",
    ],
    "Data Analyst": [
        "sql",
        "pandas",
    ]
}

HEADERS = {
    "User-Agent": "ModeusAristoBoyScout/1.0",
    "Accept": "application/rss+xml, application/xml, text/xml"
}


def clean_html(text):
    soup = BeautifulSoup(str(text or ""), "html.parser")
    for unwanted in soup.select("script, style, noscript"):
        unwanted.decompose()
    for block in soup.select("br, p, pre, li, div"):
        block.insert_after("\n")
    return soup.get_text().strip()


def _download(url, session, rss=False):
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.netloc != "qna.habr.com":
        raise ValueError("Недопустимый адрес Habr Q&A")
    headers = dict(HEADERS)
    if not rss:
        headers["Accept"] = "text/html"
    response = session.get(url, headers=headers, timeout=(20, 30), allow_redirects=False)
    response.raise_for_status()
    if response.status_code != 200:
        raise ValueError(f"HTTP {response.status_code}")
    return response.content


def get_rss(url, session=requests, raw_path=None):
    content = _download(url, session, rss=True)
    if raw_path:
        raw_path.write_bytes(content)
    feed = feedparser.parse(content)
    if not feed.entries and (feed.bozo or not feed.version):
        raise ValueError("Некорректный RSS Habr Q&A")
    return feed.entries


def discover_tag_rss(tag, session=requests):
    url = f"{BASE_URL}/tag/{tag}/questions"
    soup = BeautifulSoup(_download(url, session), "html.parser")
    for link in soup.find_all("link", href=True):
        if "rss" in link.get("type", "").lower() or "rss" in link["href"].lower():
            rss_url = urljoin(BASE_URL, link["href"])
            if rss_url.startswith(BASE_URL + "/rss/"):
                return rss_url
    raise ValueError("RSS тега не найден")


def get_date(entry):
    parsed = entry.get("published_parsed")

    if not parsed:
        parsed = entry.get("updated_parsed")

    if not parsed:
        return None

    return datetime.fromtimestamp(
        calendar.timegm(parsed),
        tz=timezone.utc
    )


def entry_to_discussion(entry, profession, tag):
    url = entry.get("link", "")

    if not isinstance(url, str) or not url:
        return None

    if urlparse(url).hostname != "qna.habr.com":
        return None

    match = re.fullmatch(r"/q/(\d+)/?", urlparse(url).path)
    if not match:
        return None

    published = get_date(entry)

    if published is None:
        return None

    cutoff = datetime.now(timezone.utc) - timedelta(
        days=MAX_AGE_DAYS
    )

    if published < cutoff:
        return None

    title = clean_html(entry.get("title"))
    text = clean_html(
        entry.get("summary") or entry.get("description")
    )

    if not title:
        return None

    return {
        "id": match.group(1),
        "profession": profession,
        "title": unescape(title),
        "text": text,
        "questions": [unescape(title)],
        "answers": [],
        "tags": [tag],
        "score": None,
        "answer_count": None,
        "url": f"{BASE_URL}/q/{match.group(1)}",
        "type": "question",
        "answers_status": "not_loaded",
        "partial": True,
        "is_mock": False,
        "source": "habr_qna",
        "raw_source": {
            key: entry.get(key) for key in ("link", "title", "summary", "description", "published", "updated")
        },
        "published_at": published.isoformat(),
        "collected_at": datetime.now(
            timezone.utc
        ).isoformat()
    }


def parse_page(question, html):
    soup = BeautifulSoup(html, "html.parser")
    body = clean_html(soup.select_one(".question__text"))
    meta = soup.select_one('meta[itemprop="answerCount"]')
    count = meta.get("content", "") if meta else ""
    expected = int(count) if count.isdecimal() else None
    answers = {}
    incomplete = False
    for node in soup.select(".answer__text"):
        wrapper = node.find_parent(id=re.compile(r"^answer_[0-9]+$"))
        text = clean_html(node)
        if not wrapper or not text:
            incomplete = True
            continue
        anchor = wrapper["id"]
        date = wrapper.select_one(".answer__date time[datetime]")
        answers[anchor] = {
            "id": anchor, "question_id": question["id"], "type": "answer",
            "source": "habr_qna", "text": text, "url": f"{question['url']}#{anchor}",
            "published_at": date["datetime"] if date else None,
            "is_accepted": bool(wrapper.select_one(".answer_solution")),
        }
    if expected is not None and len(answers) != expected:
        incomplete = True
    if not answers and expected is None:
        incomplete = True
    status = "partial" if incomplete else ("available" if answers else "no_answers")
    return {
        **question, "text": body or question["text"], "answers": list(answers.values()), "reason": None,
        "answer_count": expected, "answers_status": status, "partial": incomplete or not body,
    }


def find_fragment(discussions, fragment_id):
    for question in discussions:
        if str(question.get("external_id") or question["id"]) == fragment_id:
            return {**question, "type": "question"}
        for answer in question.get("answers") or []:
            if answer.get("id") == fragment_id:
                return answer
    return None


def collect_profession(profession, tags, *, raw_dir=None):
    unique = {}
    failures = []
    if raw_dir:
        raw_dir.mkdir(parents=True, exist_ok=True)
    with requests.Session() as session:
        for index, tag in enumerate(tags):
            try:
                url = discover_tag_rss(tag, session)
                entries = get_rss(url, session, raw_dir / f"{index}.xml" if raw_dir else None)
            except (requests.RequestException, ValueError) as exc:
                failures.append(f"{tag}: {type(exc).__name__} {exc}")
                if getattr(getattr(exc, "response", None), "status_code", None) == 429:
                    raise RuntimeError(f"habr_qna: {failures[-1]}") from exc
                continue
            for entry in entries:
                question = entry_to_discussion(entry, profession, tag)
                if question:
                    item = unique.setdefault(question["id"], question)
                    if tag not in item["tags"]:
                        item["tags"].append(tag)
        if failures:
            print("habr_qna RSS", *failures)
            if not unique:
                raise RuntimeError("habr_qna RSS — " + " | ".join(failures))
        # Один запрос на уникальный вопрос даже при пересечении тегов.
        limited = False
        for index, (qid, question) in enumerate(unique.items()):
            if limited:
                question["answers_status"] = "rate_limited"
                continue
            if index:
                time.sleep(0.5)
            try:
                html = _download(question["url"], session)
                if raw_dir:
                    (raw_dir / f"{qid}.html").write_bytes(html)
                unique[qid] = parse_page(question, html)
            except (requests.RequestException, ValueError) as exc:
                code = getattr(getattr(exc, "response", None), "status_code", None)
                limited = code == 429
                question["answers_status"] = "restricted" if code in (401, 403, 429) else "unavailable"
                question["reason"] = f"HTTP {code}" if code else type(exc).__name__
                print("habr_qna", qid, question["reason"])
    return list(unique.values())


def main():
    all_discussions = []
    errors = []

    print("MODEUSARISTO — BOYSCOUT HABR Q&A")

    for profession, tags in PROFESSIONS.items():
        print("\nПрофессия:", profession)

        discussions = collect_profession(
            profession, tags, raw_dir=DATA_DIR / "raw" / "habr" / profession
        )

        print("Найдено:", len(discussions))

        all_discussions.extend(discussions)

        if not discussions:
            errors.append(
                f"Нет свежих вопросов для {profession}"
            )

    result = {
        "source": "habr_qna",
        "collected_at": datetime.now(
            timezone.utc
        ).isoformat(),
        "total": len(all_discussions),
        "forum_discussions": all_discussions,
        "errors": errors
    }

    DATA_DIR.mkdir(parents=True, exist_ok=True)

    filename = DATA_DIR / (
        "forums_habr_"
        + datetime.now().strftime("%Y-%m-%d")
        + ".json"
    )

    with filename.open("w", encoding="utf-8") as file:
        json.dump(
            result,
            file,
            ensure_ascii=False,
            indent=2
        )

    print("\nСохранено:", filename)
    print("Всего:", len(all_discussions))
    print("Предупреждения:", errors)


if __name__ == "__main__":
    main()
