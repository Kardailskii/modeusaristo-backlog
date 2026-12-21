"""Личный поиск вакансий через GET /vacancies. Просмотр без файловой выгрузки."""
import argparse
import json
import os
import re
import sys
import time
from getpass import getpass
from pathlib import Path
from urllib import error, parse, request

from dotenv import dotenv_values, set_key


ENV_FILE = Path(__file__).with_name(".env")
API_URL = "https://api.hh.ru/vacancies"
MAX_DEPTH = 2000
PAGE_SIZE = 100
MIN_INTERVAL = 1.0
PROFESSION_QUERIES = {
    "Python Developer": "Python OR питон",
    "Java Developer": "Java",
    "Data Analyst": '"Data Analyst" OR "аналитик данных" OR "SQL аналитик"',
}


class HHAPIError(RuntimeError):
    pass


class _NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def settings():
    values = dotenv_values(ENV_FILE, encoding="utf-8-sig", interpolate=False)
    return {key: (os.getenv(key, values.get(key)) or "").strip()
            for key in ("HH_ACCESS_TOKEN", "HH_USER_AGENT")}


def _headers(config):
    token = config["HH_ACCESS_TOKEN"]
    if not token:
        raise HHAPIError("Сначала выполните python -m Boyscout.hh_parcer --setup")
    if not token.isascii() or not token.isprintable() or any(c.isspace() for c in token):
        raise HHAPIError("Введите только токен приложения без Bearer и пробелов.")
    agent = config["HH_USER_AGENT"] or "ModeusAristo/1.0"
    if not agent.isascii() or not agent.isprintable():
        raise HHAPIError("В HH_USER_AGENT нужны печатные символы ASCII.")
    return {"Authorization": f"Bearer {token}", "User-Agent": agent, "Accept": "application/json"}


def setup():
    token = getpass("Токен приложения hh.ru без Bearer (ввод скрыт): ").strip()
    email = input("Контактная почта разработчика приложения: ").strip()
    if not re.fullmatch(r"[a-zA-Z0-9._+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", email):
        raise HHAPIError("Проверьте адрес электронной почты.")
    agent = f"ModeusAristo/1.0 ({email})"
    if not token:
        raise HHAPIError("Токен не введён.")
    _headers({"HH_ACCESS_TOKEN": token, "HH_USER_AGENT": agent})
    set_key(str(ENV_FILE), "HH_ACCESS_TOKEN", token, encoding="utf-8-sig")
    set_key(str(ENV_FILE), "HH_USER_AGENT", agent, encoding="utf-8-sig")
    print("Настройки сохранены в Boyscout/.env. Не публикуйте этот файл.")
    if "HH_ACCESS_TOKEN" in os.environ or "HH_USER_AGENT" in os.environ:
        print("Переменные окружения имеют приоритет над .env.")


def _get(opener, headers, params):
    url = f"{API_URL}?{parse.urlencode(params)}"
    try:
        with opener.open(request.Request(url, headers=headers), timeout=20) as response:
            payload = json.load(response)
    except error.HTTPError as exc:
        with exc:
            status = exc.code
            if status in {401, 403}:
                raise HHAPIError(f"HTTP {status}. Проверьте авторизацию и разрешения приложения. "
                                 "При запросе капчи откройте hh.ru. Поиск остановлен.") from None
            if status == 429:
                wait = (exc.headers or {}).get("Retry-After", "")
                hint = f" Повторите не раньше чем через {wait} с." if wait.isdecimal() else ""
                raise HHAPIError(f"HTTP 429. Достигнут лимит hh.ru. Поиск остановлен.{hint}") from None
            raise HHAPIError(f"HTTP {status}. Поиск остановлен.") from None
    except OSError as exc:
        raise HHAPIError(f"Нет соединения с hh.ru ({type(exc).__name__}).") from None
    except ValueError:
        raise HHAPIError("Не удалось прочитать ответ hh.ru.") from None
    return payload


def iter_pages(query, *, limit=100, area=None, period=None, with_salary=False):
    """Один поиск, до 20 страниц без запросов отдельных карточек и дробления выдачи."""
    if not query.strip() or not 1 <= limit <= MAX_DEPTH:
        raise ValueError("Нужен запрос и лимит от 1 до 2000.")
    headers = _headers(settings())
    opener = request.build_opener(_NoRedirect())
    size = min(PAGE_SIZE, limit)
    params = {"text": query, "search_field": "name", "per_page": size}
    if area is not None:
        params["area"] = area
    if period is not None:
        params["period"] = period
    if with_salary:
        params["label"] = "with_salary"

    seen = set()
    max_pages = MAX_DEPTH // PAGE_SIZE
    for page in range(max_pages):
        if page:
            time.sleep(MIN_INTERVAL)
        payload = _get(opener, headers, {**params, "page": page})
        if not isinstance(payload, dict) or payload.get("errors") or payload.get("captcha_url"):
            raise HHAPIError("API отклонил запрос. Проверьте доступ на hh.ru.")
        items, pages = payload.get("items"), payload.get("pages")
        if (not isinstance(items, list) or type(pages) is not int or pages < 0
                or payload.get("page", page) != page or len(items) > size):
            raise HHAPIError("Некорректная структура страницы hh.ru.")
        if not items:
            break

        current = []
        for item in items:
            if not isinstance(item, dict) or item.get("archived"):
                continue
            key = str(item.get("id", ""))
            if not re.fullmatch("[0-9]+", key) or key in seen or not item.get("name"):
                continue
            seen.add(key)
            current.append(item)
            if len(seen) == limit:
                break
        yield current
        if len(seen) >= limit or page + 1 >= min(pages, max_pages):
            break


def _text(value):
    return "".join(c if c.isprintable() else " " for c in str(value or ""))


def _field(item, key):
    value = item.get(key)
    return _text(value.get("name")) if isinstance(value, dict) else ""


def _summary(item):
    parts = [_text(item["name"]), _field(item, "employer"), _field(item, "area"), _field(item, "experience")]
    return " · ".join(filter(None, parts)), f"https://hh.ru/vacancy/{item['id']}"


def browse(query, **options):
    rows = []
    for page in iter_pages(query, **options):
        rows.extend(_summary(item) for item in page)
        print(f"\rПолучено уникальных вакансий: {len(rows)}", end="", flush=True)
    print()
    if not rows:
        return 0
    matches, start = rows, 0
    while True:
        print(f"\nРезультаты {start + 1}–{min(start + 10, len(matches))} из {len(matches)}")
        for number, (title, url) in enumerate(matches[start:start + 10], start + 1):
            print(f"{number}. {title}\n   {url}")
        command = input("Enter — дальше, - — назад, /текст — фильтр, / — сброс, q — выход: ").strip()
        if command.lower() in {"q", "й"}:
            break
        if command.startswith("/"):
            term = command[1:].strip().casefold()
            selected = [row for row in rows if term in row[0].casefold()]
            if selected:
                matches, start = selected, 0
            else:
                print("Нет совпадений, предыдущая выборка сохранена.")
        elif command == "-":
            start = max(start - 10, 0)
        elif not command:
            if start + 10 >= len(matches):
                break
            start += 10
    return len(rows)


def main():
    parser = argparse.ArgumentParser(description="Личный поиск работы через API hh.ru без выгрузки в файлы.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--setup", action="store_true", help="Сохранить токен и контакт в локальном .env")
    mode.add_argument("--profession", choices=PROFESSION_QUERIES, help="Одна профессия. По умолчанию Python Developer")
    mode.add_argument("--all", action="store_true", help="Python, Java и аналитика данных одним запросом")
    mode.add_argument("--query", help="Свой запрос по названию вакансии")
    parser.add_argument("--limit", type=int, default=100, help="Максимум результатов, 1–2000")
    parser.add_argument("--area", type=int, help="Числовой ID региона из справочника hh.ru")
    parser.add_argument("--period", type=int, help="Вакансии за последние 1–30 дней")
    parser.add_argument("--with-salary", action="store_true", help="Только вакансии с указанной зарплатой")
    args = parser.parse_args()
    if not 1 <= args.limit <= MAX_DEPTH:
        parser.error("--limit должен быть от 1 до 2000")
    if args.area is not None and args.area <= 0:
        parser.error("--area должен быть положительным")
    if args.period is not None and not 1 <= args.period <= 30:
        parser.error("--period должен быть от 1 до 30")
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        parser.error("Запустите команду в интерактивном терминале без перенаправления ввода и вывода.")
    try:
        if args.setup:
            setup()
            return
        if args.all:
            query = " OR ".join(f"({q})" for q in PROFESSION_QUERIES.values())
        elif args.query is not None:
            query = args.query.strip()
            if not query:
                parser.error("Пустой поисковый запрос")
        else:
            query = PROFESSION_QUERIES[args.profession or "Python Developer"]
        shown = browse(query, limit=args.limit, area=args.area, period=args.period, with_salary=args.with_salary)
        print(f"Найдено вакансий: {shown}. Файлы с вакансиями не создавались.")
    except (KeyboardInterrupt, EOFError):
        print("\nПоиск или настройка прерваны.")
    except (HHAPIError, OSError) as exc:
        parser.exit(1, f"{exc}\n")


if __name__ == "__main__":
    main()
