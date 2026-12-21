"""SCOUT-01..03. Все ответы локальные, состояние и база временные."""
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import ExitStack
from datetime import datetime, timezone
from email.utils import format_datetime
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

import requests
from fastapi import BackgroundTasks
from fastapi.testclient import TestClient

from Boyscout.server import app
from database import db_manager as db
from Boyscout import (
    BoyScout_AI as ai, forum_parcer as forum, hh_parcer as hh, parcer,
    smartest_update as smart, trudvsem_parcer_masss as mass, trudvsem_parser as tv,
)

PROFILE = "Python Developer"
SLUG = "python-developer"
Q1 = '<div class="question__text">Запрос<br>SQL</div><meta itemprop="answerCount" content="2">' + """
<div id="answer_11"><div class="answer_solution">
<div class="answer__text"><b>Python</b><pre>x = 1
    print(x)</pre><script>noise</script></div>
<div class="answer__date"><time datetime="2026-03-18 17:00:00"></time></div>
</div></div>
<div id="answer_12"><div class="answer__text">Второй ответ</div></div>
"""
EMPTY = '<div class="question__text">Без ответов</div><meta itemprop="answerCount" content="0">'


def vacancy(key):
    return {"vacancy": {"id": key, "job-name": "Python Developer", "duty": "Проверять SQL",
                        "vac_url": "https://example.org/" + key, "company": {"name": key}}}


def response(data, status=200):
    result = requests.Response()
    result.status_code = status
    result.url = "https://qna.habr.com/"
    if not isinstance(data, str):
        data = json.dumps(data)
    result._content = data.encode()
    result.encoding = "utf-8"
    return result


def feed():
    date = format_datetime(datetime.now(timezone.utc))
    items = "".join(f"""<item><title>Вопрос {i}</title><link>https://qna.habr.com/q/{i}</link>
    <description>Описание {i}</description><pubDate>{date}</pubDate></item>""" for i in [1, 2, 1])
    return f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>{items}</channel></rss>'


class ScoutTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.temp = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.enter = stack.enter_context
        for mod, key, value in [
            (db, "DB_PATH", self.temp / "app.db"), (db, "TEST_DB_PATH", self.temp / "test.db"),
            (smart, "STATUS_FILE", self.temp / "status.json"),
            (smart, "_RUNNING", set()), (smart, "_ERRORS", {}),
            (tv, "DATA_DIR", self.temp), (mass, "DATA_DIR", self.temp),
            (mass, "CHECKPOINT_DIR", self.temp), (mass, "CHECKPOINT_ITEMS", self.temp / "rows.jsonl"),
            (mass, "CHECKPOINT_STATE", self.temp / "state.json"), (mass, "FAILED_PAGES", self.temp / "fail.jsonl"),
            (mass, "professions", {PROFILE: [PROFILE]}), (mass, "PAGE_SIZE", 2),
            (mass, "MAX_PAGES", 3), (mass, "MAX_TOTAL_VACANCIES", 10),
            (hh, "ENV_FILE", self.temp / ".env"),
        ]:
            self.enter(patch.object(mod, key, value))
        self.enter(patch.dict(os.environ, {"SCOUT_USE_HH": "false",
                                         "HH_USER_AGENT": "", "HH_ACCESS_TOKEN": "fixture"}))
        self.enter(patch.object(tv, "time"))
        self.enter(patch.object(forum, "time"))
        self.offsets = []
        self.visits = []
        self.timeouts = 0
        self.fail_rss = False
        self.q1_code = 200
        self.rss = feed()
        self.enter(patch.object(requests.Session, "get", side_effect=self.http))

    def http(self, url, **kwargs):
        self.visits.append(url)
        if url == tv.API_URL:
            params = kwargs["params"]
            offset = params["offset"]
            self.offsets.append(offset)
            self.assertEqual(kwargs["timeout"], (10, 40))
            if offset == 1 and self.timeouts:
                self.timeouts -= 1
                raise requests.Timeout("fixture timeout")
            ids = ["AB", "BC", ""][offset]
            return response({"status": "200", "results": {"vacancies": [vacancy(k) for k in ids]}})
        self.assertFalse(kwargs["allow_redirects"])
        if "/tag/" in url:
            return response('<link type="application/rss+xml" href="/rss/tag_questions/340">')
        if "/rss/" in url:
            if self.fail_rss:
                raise requests.ConnectionError("fixture offline")
            return response(self.rss)
        if url.endswith("/q/1"):
            return response(Q1, self.q1_code)
        if url.endswith("/q/2"):
            return response("", 403)
        self.fail(url)

    def test_pagination_and_retry(self):
        for retry in (0, 1):
            for mode in ("normal", "mass"):
                with self.subTest(mode=mode, retry=retry):
                    self.offsets.clear()
                    self.timeouts = retry
                    if mode == "normal":
                        rows = tv.collect_profession(PROFILE, [PROFILE], limit=10, page_size=2,
                                                     raw_dir=self.temp / "raw")
                    else:
                        rows, complete = mass.collect_massive()
                        self.assertTrue(complete)
                        mass.save_collection_json(rows, complete)
                        document = json.loads(next(self.temp.glob("trudvsem_*.json")).read_text(encoding="utf-8"))
                        self.assertEqual(rows, document["vacancies"])
                        mass.CHECKPOINT_STATE.unlink()
                        mass.CHECKPOINT_ITEMS.unlink()
                    self.assertEqual(self.offsets, [0, 1] + [1] * retry + [2])
                    self.assertEqual([row["id"] for row in rows], list("ABC"))
        raw = json.loads((self.temp / "raw/0/1.json").read_text(encoding="utf-8"))
        self.assertEqual(raw["response"]["results"]["vacancies"][0], vacancy("B"))
        self.assertEqual(raw["params"], {"text": PROFILE, "offset": 1, "limit": 2})

    def test_resume_from_exact_offset(self):
        self.timeouts = 3
        rows, complete = mass.collect_massive()
        self.assertFalse(complete)
        self.assertEqual([row["id"] for row in rows], list("AB"))
        self.assertEqual(self.offsets, [0, 1, 1, 1])
        failure = json.loads(mass.FAILED_PAGES.read_text(encoding="utf-8"))
        self.assertIn("offset=1&limit=2", failure["url"])
        self.assertIn("Timeout", failure["reason"])
        self.offsets.clear()
        rows, complete = mass.collect_massive()
        self.assertTrue(complete)
        self.assertEqual(self.offsets, [1, 2])
        self.assertEqual([row["id"] for row in rows], list("ABC"))

    def test_habr(self):
        questions = forum.collect_profession(PROFILE, ["python", "django"], raw_dir=self.temp)
        self.assertEqual(len(questions), 2)
        q1, q2 = questions
        self.assertEqual(q1["tags"], ["python", "django"])
        self.assertEqual(self.visits.count(q1["url"]), 1)
        self.assertEqual((q2["answers"], q2["answers_status"], q2["partial"]), ([], "restricted", True))
        self.assertEqual(q1["text"], "Запрос\nSQL")
        self.assertEqual(q1["answers_status"], "available")
        self.assertEqual([a["id"] for a in q1["answers"]], ["answer_11", "answer_12"])
        answer = forum.find_fragment(questions, "answer_11")
        self.assertTrue(answer["is_accepted"])
        self.assertEqual(answer["url"], "https://qna.habr.com/q/1#answer_11")
        self.assertEqual(answer["question_id"], "1")
        self.assertIn("\n    print(x)", answer["text"])
        self.assertNotIn("noise", answer["text"])
        empty = forum.parse_page(q2, EMPTY)
        self.assertEqual((empty["answers_status"], empty["partial"]), ("no_answers", False))
        self.assertTrue(forum.parse_page(q2, "<html></html>")["partial"])
        blank = forum.parse_page(q1, Q1.replace("Второй ответ", "  "))
        self.assertTrue(blank["partial"])
        self.assertEqual(len(blank["answers"]), 1)
        self.assertIsNone(forum.entry_to_discussion({"link": "https://example.org/q/1"}, PROFILE, "sql"))

    def test_refresh_failure_recovery(self):
        self.enter(patch.object(ai, "ollama_summary", return_value={"key_skills": ["Python"]}))
        with patch.object(forum, "collect_profession", wraps=forum.collect_profession) as habr, \
             patch.object(tv, "search_vacancies", wraps=tv.search_vacancies) as jobs:
            self.assertEqual(smart._perform_refresh(SLUG), (2, 2))
            self.assertEqual((habr.call_args.args[0], jobs.call_args.args[0]), (PROFILE, PROFILE))
        before = smart._get_data(PROFILE)
        self.assertEqual(sorted(v["external_id"] for v in before["vacancies"]), ["A", "B"])
        questions = before["forum_discussions"]
        self.assertEqual(forum.find_fragment(questions, "2")["answers_status"], "restricted")
        self.assertEqual(forum.find_fragment(questions, "answer_11")["type"], "answer")
        self.fail_rss = True
        with self.assertRaisesRegex(RuntimeError, "habr_qna.*ConnectionError.*offline"):
            smart._perform_refresh(SLUG)
        self.assertEqual(smart._get_data(PROFILE), before)
        self.fail_rss = False
        self.q1_code = 403
        smart._perform_refresh(SLUG)
        cached = smart._get_data(PROFILE)["forum_discussions"]
        self.assertTrue(forum.find_fragment(cached, "answer_11")["cached"])
        self.q1_code = 200
        self.assertEqual(smart._perform_refresh(SLUG), (2, 2))
        again = smart._get_data(PROFILE)["forum_discussions"]
        self.assertEqual(forum.find_fragment(again, "answer_11"), forum.find_fragment(questions, "answer_11"))
        self.assertEqual(len(again), 2)
        with patch.object(ai, "ollama_summary", return_value=None):
            with self.assertRaisesRegex(RuntimeError, "Qwen"):
                smart._perform_refresh(PROFILE)
        self.assertEqual(smart._get_data(PROFILE)["forum_discussions"], again)

    def test_fastapi_and_force(self):
        self.enter(patch.object(ai, "ollama_summary", return_value={"key_skills": ["Python"]}))
        with TestClient(app) as client:
            body = {"profession": SLUG, "level": "Junior"}
            self.assertEqual(client.post("/scout/search", json=body).json()["refresh_status"], "running")
            self.assertEqual(client.get("/scout/status/" + SLUG).json()["status"], "completed")
            self.assertEqual(client.post("/scout/search", json=body).json()["status"], "ready")
            self.assertEqual(client.post("/scout/search", json={"profession": SLUG}).status_code, 422)
            self.assertEqual(client.get("/api/professions/Python Developer").status_code, 200)
            tasks = BackgroundTasks()
            self.assertEqual(smart.maybe_schedule_refresh(SLUG, tasks)[0], "fresh")
            self.assertEqual(smart.maybe_schedule_refresh(SLUG, tasks, force=True)[0], "scheduled")
            self.assertEqual(smart.maybe_schedule_refresh(SLUG, tasks, force=True)[0], "processing")
            self.fail_rss = True
            import asyncio
            asyncio.run(tasks())
            status = client.get("/scout/status/" + SLUG).json()
            self.assertEqual(status["status"], "failed")
            self.assertIn("habr_qna", status["error"])
            self.fail_rss = False
            client.post("/scout/search", json=body)
            self.assertEqual(smart.refresh_status(SLUG)["status"], "completed")
            with patch("requests.post") as send:
                send.return_value.json.return_value = {"ok": True, "data": {
                    "persona": {"name": "Test", "main_tasks":["Тестировать API"]}, "question": "Q", "answer": "A"}}
                for action, data in [("persona", {"profession": PROFILE}), ("question", {"message": "Q"}),
                                     ("answer", {"question": "Q", "facts": [], "persona": {}})]:
                    result = client.post("/api/ai/" + action, json=data)
                    self.assertEqual(result.status_code, 200)
                    self.assertIn(action, result.json())

    def test_corpus_over_http(self):
        self.enter(patch.object(ai, "ollama_summary", return_value={"key_skills": ["Python"]}))
        with TestClient(app) as client:
            url = "/scout/corpus"
            query = {"profession": SLUG}
            self.assertEqual(client.get(url, params=query).json()["sources"], [])
            self.assertEqual(client.get(url, params={"profession": "unknown"}).status_code, 422)
            body = {**query, "level": "Middle"}
            client.post("/scout/search", json=body)
            cached = client.post("/scout/search", json=body).json()
            corpus = client.get(url, params=query).json()
            self.assertEqual(cached["snapshot_id"], corpus["snapshot_id"])
            self.assertEqual(len(corpus["sources"]), 4)
            self.assertTrue(all(row["provenance"] == "real" for row in corpus["sources"]))
            self.assertTrue(all(row["is_mock"] is False for row in corpus["sources"]))
            only_questions = client.get(url, params={**query, "source_type": "discussion"}).json()
            self.assertEqual(len(only_questions["sources"]), 2)
            example = cached["knowledge_base"]["technical_question_examples"][0]
            citation = {key: example[key] for key in ("snapshot_id", "source_id", "source_version")}
            params = {**query, **citation}
            before = client.get(url + "/source", params=params)
            self.assertEqual(before.status_code, 200)
            self.assertEqual(before.json()["answers"][0]["id"], "answer_11")
            self.q1_code = 403
            smart._perform_refresh(SLUG)
            latest = client.get(url, params=query).json()
            self.assertNotEqual(corpus["snapshot_id"], latest["snapshot_id"])
            self.assertEqual(client.get(url + "/source", params=params).json(), before.json())
            for wrong in ({"snapshot_id": latest["snapshot_id"]}, {"snapshot_id": "absent"},
                          {"source_id": "absent"}, {"profession": "Java Developer"}):
                result = client.get(url + "/source", params={**params, **wrong})
                self.assertEqual(result.status_code, 404)
            with patch.object(db, "DB_PATH", self.temp / "absent.db"):
                self.assertEqual(client.get(url, params=query).status_code, 503)

    def test_rejected_refresh_preserves_snapshot_and_audit(self):
        import sqlite3
        from contextlib import closing

        self.enter(patch.object(ai, "ollama_summary", return_value={"key_skills": ["Python"]}))
        smart._perform_refresh(SLUG)
        before = smart._get_data(PROFILE)
        rows = [tv.normalize_vacancy(vacancy(key), PROFILE) for key in ("mock", "legacy")]
        rows[0]["is_mock"] = True
        del rows[1]["is_mock"]
        with patch.object(tv, "search_vacancies", return_value=rows):
            with self.assertRaisesRegex(RuntimeError, "нет данных"):
                smart._perform_refresh(PROFILE)
        self.assertEqual(smart._get_data(PROFILE), before)
        with closing(sqlite3.connect(db.DB_PATH)) as connection:
            audit, = connection.execute("SELECT audit FROM scout_rejected_runs").fetchone()
            count, = connection.execute("SELECT count(*) FROM scout_snapshots").fetchone()
            ids = {row[0] for row in connection.execute("SELECT external_id FROM vacancies")}
        self.assertEqual(count, 1)
        self.assertEqual(ids, {"A", "B"})
        self.assertEqual([row["provenance"] for row in json.loads(audit)["diagnostics"]], ["mock", "unknown"])

    def test_ai_input(self):
        v = ai.normalize_vacancy(tv.normalize_vacancy(vacancy("A"), PROFILE))
        q = ai.normalize_discussion(forum.collect_profession(PROFILE, ["python"])[0])
        knowledge = ai.build_knowledge(PROFILE, [v], [q])
        with patch.object(ai.request, "urlopen", return_value=io.BytesIO(b'{"done": false}')) as send:
            self.assertIsNone(ai.ollama_summary(knowledge, "test"))
        prompt = json.loads(send.call_args.args[0].data)["prompt"]
        for item in ["Python", "Проверять SQL", "Вопрос 1"]:
            self.assertIn(item, prompt)
        mock = {**v, "is_mock": True}
        self.assertEqual(ai.normalize_vacancy(mock)["provenance"], "mock")
        self.assertEqual(ai.prepare_corpus([mock], [])[0], [])

    def test_research_never_pulls_hh_even_with_legacy_settings(self):
        os.environ["SCOUT_USE_HH"] = "true"
        self.enter(patch.object(ai, "ollama_summary", return_value={"key_skills": ["Python"]}))
        with patch.object(hh, "_get") as get:
            self.assertEqual(smart._perform_refresh(SLUG), (2, 2))
        get.assert_not_called()
        self.assertEqual({v["source"] for v in smart._get_data(PROFILE)["vacancies"]}, {"trudvsem"})
        sample = {"id": "42", "name": "Python", "profession": PROFILE, "source": "hh.ru", "is_mock": False,
                  "description": "Python API", "url": "https://hh.ru/vacancy/42"}
        self.assertEqual(ai.prepare_corpus([sample], [])[0], [])

    def test_malformed_and_empty_page(self):
        for data in ({"results": {}}, {"status": "500"}, ["corrupt"]):
            with patch.object(requests.Session, "get", return_value=response(data)):
                with self.assertRaises(tv.PageError):
                    tv.search_vacancies(SLUG)
        with patch.object(requests.Session, "get", return_value=response({"results": {"vacancies": []}})):
            self.assertEqual(tv.search_vacancies(SLUG), [])
        self.assertEqual(tv.canonical_profession("java-developer"), "Java Developer")
        self.assertEqual(tv.canonical_profession("data_analyst"), "Data Analyst")
        self.assertFalse(tv.is_relevant_vacancy({"name": "JavaScript"}, "Java Developer"))

    def test_hh_2000_results_in_20_requests(self):
        def fake(opener, headers, params):
            self.assertEqual(headers["Authorization"], "Bearer fixture")
            self.assertEqual(params["per_page"], 100)
            self.assertEqual((params["area"], params["period"], params["label"]), (1, 7, "with_salary"))
            start = params["page"] * 100
            return {"pages": 500, "page": params["page"], "items": [
                {"id": str(start + i), "name": "Python"} for i in range(100)
            ]}

        with patch.object(hh, "_get", side_effect=fake) as get, patch.object(hh.time, "sleep") as pause:
            pages = list(hh.iter_pages("Python", limit=2000, area=1, period=7, with_salary=True))
        self.assertEqual([call.args[-1]["page"] for call in get.call_args_list], list(range(20)))
        self.assertEqual(len({row["id"] for page in pages for row in page}), 2000)
        self.assertEqual(pause.call_count, 19)
        self.assertTrue(all(call.args == (1.0,) for call in pause.call_args_list))

    def test_hh_deduplicates_and_stops_at_limit(self):
        def page(*keys):
            return {"pages": 5, "items": [{"id": k, "name": "Java", "archived": k == "2"} for k in keys]}
        with patch.object(hh, "_get", side_effect=[page("1", "1", "2"), page("3", "bad", "4")]) as get, \
             patch.object(hh.time, "sleep"):
            records = [row for group in hh.iter_pages("Java", limit=3) for row in group]
        self.assertEqual(get.call_count, 2)
        self.assertEqual([row["id"] for row in records], ["1", "3", "4"])
        with patch.object(hh, "_get", return_value={"pages": 0, "items": []}) as get:
            self.assertEqual(list(hh.iter_pages("Python")), [])
            get.assert_called_once()

    def test_hh_https_search_and_discrete_headers(self):
        from urllib.parse import parse_qs, urlsplit

        os.environ["HH_USER_AGENT"] = "ModeusAristo/1.0 (dev@example.org)"
        with patch.object(hh.request.OpenerDirector, "open", return_value=io.BytesIO(
                b'{"pages":1,"items":[{"id":"7","name":"Java"}]}')) as send:
            results = list(hh.iter_pages("Java", limit=1))
        send.assert_called_once()
        req = send.call_args.args[0]
        self.assertEqual(req.get_method(), "GET")
        self.assertEqual(req.full_url.split("?")[0], "https://api.hh.ru/vacancies")
        self.assertNotIn("fixture", req.full_url)
        self.assertEqual(parse_qs(urlsplit(req.full_url).query), {
            "text": ["Java"], "search_field": ["name"], "page": ["0"], "per_page": ["1"],
        })
        self.assertEqual(req.get_header("Authorization"), "Bearer fixture")
        self.assertEqual(req.get_header("User-agent"), os.environ["HH_USER_AGENT"])
        self.assertEqual(results[0][0]["id"], "7")

    def test_hh_blocks_auth_errors_redirects_captcha_and_throttling(self):
        for code in (301, 401, 403, 429, 503):
            exc = HTTPError(hh.API_URL, code, "fixture", {"Retry-After": "30"}, io.BytesIO())
            with patch.object(hh.request.OpenerDirector, "open", side_effect=exc) as send:
                with self.assertRaisesRegex(hh.HHAPIError, str(code)) as err:
                    list(hh.iter_pages(PROFILE))
                send.assert_called_once()
                self.assertNotIn("fixture", str(err.exception))
                if code == 429:
                    self.assertIn("30", str(err.exception))
        self.assertIsNone(hh._NoRedirect().redirect_request(None, None, 301, "", {}, "https://example.org"))
        for bad in ({"errors": [{"type": "captcha_required"}]}, {"captcha_url": "x"},
                    {"pages": 1}, {"pages": 2, "items": [], "page": 1}, []):
            with patch.object(hh, "_get", return_value=bad) as get, self.assertRaises(hh.HHAPIError):
                list(hh.iter_pages(PROFILE))
            get.assert_called_once()

    def test_hh_token_setup_and_precedence(self):
        os.environ.pop("HH_ACCESS_TOKEN")
        os.environ.pop("HH_USER_AGENT")
        with patch.object(hh, "getpass", return_value="fixture"), \
             patch("builtins.input", return_value="dev@example.org"):
            hh.setup()
        self.assertEqual(hh.settings()["HH_ACCESS_TOKEN"], "fixture")
        self.assertEqual(hh.settings()["HH_USER_AGENT"], "ModeusAristo/1.0 (dev@example.org)")
        os.environ["HH_ACCESS_TOKEN"] = "other"
        self.assertEqual(hh.settings()["HH_ACCESS_TOKEN"], "other")
        for bad in ("", "Bearer value", "bad\nheader"):
            os.environ["HH_ACCESS_TOKEN"] = bad
            with self.assertRaises(hh.HHAPIError), patch.object(hh, "_get") as get:
                list(hh.iter_pages(PROFILE))
            get.assert_not_called()

    def test_hh_interactive_search_has_no_file_export(self):
        response = {"pages": 1, "items": [
            {"id": str(k), "name": "Example", "area": {"name": "Казань" if k == 1 else "Самара"},
             "description": "private text", "alternate_url": "https://example.org"} for k in range(12)
        ]}
        with patch.object(sys, "argv", ["parcer.py", "--all", "--limit", "500"]), \
             patch.object(sys.stdin, "isatty", return_value=True), \
             patch.object(sys.stdout, "isatty", return_value=True), \
             patch("builtins.input", side_effect=["", "-", "/казань", "/", "q"]), \
             patch.object(hh, "_get", return_value=response) as get, \
             patch("builtins.print") as display, patch.object(Path, "write_text") as save:
            parcer.main()
        save.assert_not_called()
        get.assert_called_once()
        query = get.call_args.args[-1]["text"]
        for term in ("Python", "Java", "аналитик данных"):
            self.assertIn(term, query)
        printed = str(display.call_args_list)
        self.assertIn("1–1 из 1", printed)
        self.assertIn("11–12 из 12", printed)
        self.assertIn("https://hh.ru/vacancy/1", printed)
        for private in ("fixture", "private text", "example.org"):
            self.assertNotIn(private, printed)

    def test_hh_no_redirected_output_and_bad_arguments(self):
        with patch.object(hh, "_get") as get, patch.object(sys.stdin, "isatty", return_value=True), \
             patch.object(sys.stdout, "isatty", return_value=False), patch.object(sys, "stderr", io.StringIO()):
            for args in ([], ["--limit", "2001"], ["--limit", "0"], ["--output", "dump.json"],
                         ["--area", "-1"], ["--period", "31"], ["--all", "--query", "Java"]):
                with patch.object(sys, "argv", ["hh_parcer.py", *args]), self.assertRaises(SystemExit):
                    hh.main()
        get.assert_not_called()
        with patch.object(hh, "_get") as get, self.assertRaises(ValueError):
            list(hh.iter_pages("x", limit=2001))
        get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
