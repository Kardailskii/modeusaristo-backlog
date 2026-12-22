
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

if __package__:
    from .professions import tags_by_profession as PROFESSIONS
else:
    from professions import tags_by_profession as PROFESSIONS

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
    response = None
    for attempt in range(2):
        try:
            response = session.get(url, headers=headers, timeout=(20, 60), allow_redirects=False)
            break
        except (requests.Timeout, requests.ConnectionError):
            if attempt == 1:
                raise
            time.sleep(1.0)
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


RSS_CACHE_FILE = Path(__file__).resolve().parent / "data" / "habr_rss_cache.json"


def _read_rss_cache():
    try:
        cache = json.loads(RSS_CACHE_FILE.read_text(encoding="utf-8"))
        return cache if isinstance(cache, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_rss_cache(cache):
    try:
        RSS_CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = RSS_CACHE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(RSS_CACHE_FILE)
    except OSError:
        pass


def discover_tag_rss(tag, session=requests):
    key = str(tag).strip().lower()
    cache = _read_rss_cache()
    cached = cache.get(key)
    if isinstance(cached, str) and cached.startswith(BASE_URL + "/rss/"):
        return cached
    url = f"{BASE_URL}/tag/{tag}/questions"
    soup = BeautifulSoup(_download(url, session), "html.parser")
    for link in soup.find_all("link", href=True):
        if "rss" in link.get("type", "").lower() or "rss" in link["href"].lower():
            rss_url = urljoin(BASE_URL, link["href"])
            if rss_url.startswith(BASE_URL + "/rss/"):
                cache[key] = rss_url
                _write_rss_cache(cache)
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


def collect_profession(profession, tags, *, raw_dir=None, limit=None):
    unique = {}
    failures = []
    invalid_tags = []
    if raw_dir:
        raw_dir.mkdir(parents=True, exist_ok=True)
    with requests.Session() as session:
        for index, tag in enumerate(tags):
            try:
                url = discover_tag_rss(tag, session)
                entries = get_rss(url, session, raw_dir / f"{index}.xml" if raw_dir else None)
            except (requests.RequestException, ValueError) as exc:
                code = getattr(getattr(exc, "response", None), "status_code", None)
                if code == 429:
                    raise RuntimeError(f"habr_qna: {tag}: HTTP 429") from exc
                if code in (404, 410):
                    invalid_tags.append(tag)
                    failures.append(f"{tag}: тег не найден на qna.habr.com")
                else:
                    failures.append(f"{tag}: {type(exc).__name__} {exc}")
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
                if invalid_tags and len(invalid_tags) == len(failures):
                    raise RuntimeError(
                        "habr_qna: теги не найдены на qna.habr.com: "
                        + ", ".join(invalid_tags)
                        + ". Укажите другие теги Habr Q&A."
                    )
                raise RuntimeError("habr_qna RSS — " + " | ".join(failures))
        if limit:
            unique = dict(list(unique.items())[:limit])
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
