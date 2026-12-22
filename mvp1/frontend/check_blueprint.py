"""Browser acceptance check in a disposable copy. No external API or real n8n."""

import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path = [p for p in sys.path if Path(p).resolve() != ROOT / "frontend"]


def click(page, action):
    page.locator(f'button[data-do="{action}"]:visible').first.click()


def check_frame(page):
    page.goto((ROOT / "Blueprint.html").as_uri())
    for width, height in [(1440, 900), (1280, 720), (390, 844)]:
        page.set_viewport_size({"width": width, "height": height})
        for z in [0.8, 1, 1.25, 1.5]:
            for node in ["A1", "A5"]:
                page.fill("#search", node)
                page.press("#search", "Enter")
                page.evaluate("z=>zoom(z)", z)
                click(page, "center")
                assert page.evaluate("""() => {
                  const card=document.querySelector('.selected').getBoundingClientRect();
                  const graph=document.querySelector('#viewport').getBoundingClientRect();
                  return graph.top>=document.querySelector('.top').getBoundingClientRect().bottom-.5
                    && graph.bottom<=document.querySelector('.bottom').getBoundingClientRect().top+.5
                    && card.top>=graph.top && card.left>=graph.left
                    && card.bottom<=graph.bottom && card.right<=graph.right;
                }"""), (width, height, z, node)
    page.set_viewport_size({"width": 1440, "height": 900})

    print("OK frame: 24 combinations")


def check_offline(page, folder):
    page.goto((ROOT / "Blueprint.html").as_uri())
    assert page.locator(".node").count() == 11
    assert page.locator(".zun").count() == 3
    page.locator(".zun summary").first.click()
    assert "Как проверить" in page.inner_text("#info")
    page.locator(".zun button[data-do=select]").first.click()
    assert "pytest" in page.inner_text("#info")
    page.locator(".fold[data-id=F2]").click()
    assert not page.locator(".card[data-id=A3]").count()
    page.fill("#search", "A3")
    page.press("#search", "Enter")
    assert page.locator(".selected .card").get_attribute("data-id") == "A3"
    click(page, "overview")
    card = page.locator(".card[data-id=A1]")
    box = card.bounding_box()
    x, y = box["x"] + 50, box["y"] + 40
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 26, y - 8, steps=6)
    page.mouse.up()
    assert abs(card.bounding_box()["x"] - box["x"] + 26) < 2
    click(page, "plus")
    zoom = page.inner_text("#percent")
    page.reload()
    assert page.inner_text("#percent") == zoom
    common = ROOT / "activity-zun.json"
    page.set_input_files("#file", common)
    page.wait_for_function("document.querySelectorAll('.node').length===5")
    assert "Сверяю HTTP" in page.inner_text("#info")
    page.locator(".card[data-id=A2]").click()
    assert "пока не добавлены" in page.inner_text("#info")
    v2 = json.loads(common.read_text(encoding="utf-8"))
    v2.update(version=2, nodes=v2["nodes"][:-1])
    path = folder / "next.json"
    path.write_text(json.dumps(v2), encoding="utf-8")
    page.set_input_files("#file", path)
    page.wait_for_function(
        "document.querySelector('.selected button').dataset.id==='T1'"
    )
    v2["nodes"][2]["parent_id"] = "missing-F1"
    path.write_text(json.dumps(v2), encoding="utf-8")
    page.set_input_files("#file", path)
    page.wait_for_function(
        "document.querySelector('#toast').innerText.includes('missing-F1')"
    )
    assert "T1" in page.inner_text("#toast")
    assert page.locator(".node").count() == 4
    page.set_viewport_size({"width": 390, "height": 844})
    click(page, "panel")
    assert "создания заказа" in page.inner_text("aside")
    page.set_viewport_size({"width": 1440, "height": 900})
    print("OK offline: graph, navigation, versions, broken parent, mobile")


def check_move(page):
    page.goto((ROOT / "Blueprint.html").as_uri())
    page.set_viewport_size({"width": 1440, "height": 900})
    click(page, "overview")

    def drop(dest):
        def center(key):
            box = page.locator(".card[data-id=" + key + "]").bounding_box()
            return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2

        page.mouse.move(*center("T1"))
        page.mouse.down()
        page.mouse.move(*center(dest), steps=8)
        assert page.locator(".receiving" if dest == "F2" else ".denied").count() == 1
        page.mouse.up()

    original = page.evaluate("data")
    drop("A4")
    assert page.evaluate("data") == original
    drop("F2")
    assert "Z1" in page.inner_text("dialog")
    click(page, "confirmMove")
    moved = page.evaluate("data")
    task = next(n for n in moved["nodes"] if n["id"] == "T1")
    assert task["parent_id"] == "F2"
    assert [n for n in moved["nodes"] if n.get("parent_id") == "F2"][-1] == task
    for key in ["sources", "action_zun_links", "zun_items"]:
        assert original[key] == moved[key]
    assert [n for n in moved["nodes"] if n["kind"] == "action"] == [
        n for n in original["nodes"] if n["kind"] == "action"
    ]
    click(page, "undoMove")
    assert page.evaluate("data") == original
    click(page, "moveTask")
    click(page, "confirmMove")
    assert page.evaluate("data") == moved
    click(page, "undoMove")
    print(
        "OK drag: invalid target, preview, move, undo, keyboard alternative, same evidence and ZUN"
    )


def check_home(page):
    page.goto("http://127.0.0.1:8000/blueprint")
    page.get_by_role("heading",name="Новое исследование").wait_for()
    page.select_option("#homeRole","Python Developer")
    page.select_option("#homeLevel","Middle")
    page.get_by_role("button", name="Начать исследование").click()
    page.wait_for_selector("#resultView")
    assert page.evaluate("data.level==='Middle' && data.interview.messages.length>=2")
    assert page.evaluate("data.sources.length && activeMapId && !isExample()")
    mid=page.evaluate("activeMapId")
    click(page,"showAction")
    page.wait_for_selector("main:visible")
    assert page.evaluate("chosen.kind==='action'")
    click(page,"home")
    page.locator(f'#history [data-id="{mid}"]').click()
    page.wait_for_selector("#resultView")
    assert page.evaluate("activeMapId")==mid
    click(page,"home")
    page.select_option("#homeRole","Data Analyst")
    page.wait_for_function("document.getElementById('homeHint')?.textContent.includes('нет источников')")
    assert page.locator("#launch").inner_text().startswith("Собрать источники")
    print("OK home: profession, level, automated draft, evidence, map, history, missing data")


def check_agent_navigation(page):
    page.goto("http://127.0.0.1:8000/blueprint")
    click(page, "research")
    page.wait_for_selector("#records button")
    page.select_option("#level", "Middle")
    click(page, "agents")
    page.wait_for_selector("#question")
    assert page.inner_text("nav .active") == "Интервью"
    assert page.evaluate("work.profession==='Python Developer' && work.level==='Middle'")
    page.fill("#question", "Тест черновика")
    click(page, "map")
    click(page, "agents")
    assert page.input_value("#question") == "Тест черновика"
    print("OK Agents tab: first click, selected level, draft after returning from map")


def check_live(page, folder):
    page.goto("http://127.0.0.1:8000/blueprint")
    click(page, "research")
    page.wait_for_selector("#records button")
    click(page, "snapshot")
    page.wait_for_selector("#question")
    # Simulate one failed request, then exercise the actual local agents.
    page.route(
        "**/api/ai/persona",
        lambda r: r.fulfill(status=502, json={"detail": "n8n offline"}),
    )
    click(page, "suggest")
    page.wait_for_selector("#problem:visible")
    assert "вручную" in page.inner_text("#problem")
    page.unroute("**/api/ai/persona")
    click(page, "suggest")
    page.wait_for_function("document.querySelector('#question').value.length>0")
    click(page, "respond")
    page.wait_for_function("document.querySelector('#answer').value.length>0")
    assert page.locator("#steps .step").count() == 5
    assert "Цитата Scout" in page.inner_text("#origin")
    page.locator("#proofs button").first.click()
    assert page.evaluate("work.corpus.snapshot_id") in page.inner_text("dialog")
    page.keyboard.press("Escape")
    page.fill("#answer", "Другая формулировка")
    assert "повторная проверка" in page.inner_text("#origin")
    assert page.evaluate("!work.proof")
    click(page, "respond")
    page.wait_for_selector("#proofs button")
    click(page, "more")
    assert "M2" in page.inner_text(".turn")
    if out := os.getenv("MODEUS_QA_OUT"):
        Path(out).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(out) / "agents.png"))
    click(page, "compose")
    page.wait_for_selector("main:visible")
    assert "Синтетическое интервью" in page.inner_text("#info")
    assert "Источник не указан" not in page.inner_text("#info")
    quote = page.inner_text("#info h2")
    click(page, "linkSource")
    source_index = page.evaluate(
        "data.sources.findIndex(s=>s.source_id===chosen.evidence.evidence_source_ids[0])"
    )
    assert source_index >= 0
    page.select_option("#record", str(source_index))
    assert quote in page.inner_text("#original")
    page.fill("#quote", "__unrelated__")
    click(page, "verify")
    page.wait_for_selector("#error:visible")
    assert "дословно" in page.inner_text("#error")
    page.fill("#quote", quote)
    click(page, "verify")
    page.wait_for_selector("dialog", state="hidden")
    for kind in ("knowledge", "ability", "skill"):
        click(page, "addZ")
        page.select_option("#kind", kind)
        for key in ("description", "rationale", "assessment"):
            page.fill("#" + key, kind + " " + key)
        click(page, "attach")
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    page.reload()
    click(page, "open")
    click(page, "remote")
    page.wait_for_selector("dialog", state="hidden")
    assert page.locator(".zun").count() == 3
    assert quote in page.inner_text("#info")
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    assert "Версия 3" in page.inner_text("#subtitle")
    for fmt in ("json", "md"):
        click(page, "export")
        with page.expect_download() as download:
            click(page, fmt)
        out = folder / ("export." + fmt)
        download.value.save_as(out)
        text = out.read_text(encoding="utf-8")
        assert "skill assessment" in text
        if fmt == "json":
            exported = json.loads(text)
            assert len(exported["action_zun_links"]) == 3
            assert (
                exported["sources"][0]["snapshot_id"] == exported["scout_snapshot_id"]
            )
            assert exported["interview"]["mode"] == "synthetic"
            assert exported["snapshot_id"] == exported["scout_snapshot_id"]
            action = next(n for n in exported["nodes"] if n["kind"] == "action")
            assert action["evidence"]["evidence_message_ids"] == ["M2"]
            assert action["title"] in action["evidence"]["quotes"][0]
    print(
        "OK API: Scout, agent error + actual extractive agents, compose, quote, 3 ZUN, v2, JSON/Markdown"
    )


def check_creation(page):
    before = page.evaluate("JSON.stringify(data)")
    page.locator(".root .node-add").click()
    page.fill("#nodeName", "   ")
    assert page.locator("[data-do=createNode]").is_disabled()
    page.keyboard.press("Escape")
    assert page.evaluate("JSON.stringify(data)") == before
    ids = [page.evaluate("root.id")]
    for i, title in enumerate(
        ["Разработка API", "Создать заказ", "Сверить HTTP-статус с OpenAPI"]
    ):
        page.keyboard.press("Insert")
        assert page.evaluate("document.getElementById('parent').value") == ids[-1]
        page.fill("#nodeName", title)
        assert title in page.inner_text("#nodePath")
        if i == 2:
            page.fill("#context", "Получен ответ на POST /orders")
            page.fill("#result", "Статус соответствует контракту")
        page.locator("[data-do=createNode]").evaluate("el=>{el.click();el.click()}")
        assert "Нужны источники" in page.inner_text("#info")
        ids.append(page.evaluate("chosen.id"))
    page.locator(".selected .node-add").click()
    for key in ("description", "rationale", "assessment"):
        page.fill("#" + key, "OpenAPI " + key)
    click(page, "attach")
    assert page.locator(".unsaved").count() == 1
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    mid = page.evaluate("activeMapId")
    page.reload()
    click(page, "open")
    page.fill("#ref", mid)
    click(page, "lookup")
    page.wait_for_selector("dialog", state="hidden")
    saved = page.evaluate("data")
    assert len(saved["nodes"]) == len(json.loads(before)["nodes"]) + 3
    for parent, child in zip(ids, ids[1:]):
        assert (
            next(n for n in saved["nodes"] if n["id"] == child)["parent_id"] == parent
        )
    assert saved["action_zun_links"][-1]["action_id"] == ids[-1]
    print("OK creation: cancel, 3 nodes, ZUN, save and reopen by ID")


def check_edit(page):
    version = page.evaluate("data.version")
    mid = page.evaluate("activeMapId")
    original = page.evaluate("id=>api('/api/maps/'+id).then(x=>x.map)", mid)
    aid = next(
        n["id"]
        for n in original["nodes"]
        if n["kind"] == "action" and n.get("evidence", {}).get("evidence_source_ids")
    )
    page.evaluate("id=>select(id,true)", aid)
    click(page, "edit")
    page.fill("#edit-title", "  ")
    assert page.locator("[data-do=applyEdit]").is_disabled()
    page.fill("#edit-title", "Проверить контракт заказа")
    assert (
        page.inner_text("#diff del")
        and page.inner_text("#diff ins") == "Проверить контракт заказа"
    )
    click(page, "applyEdit")
    assert page.evaluate("chosen.evidence_recheck"), page.evaluate(
        "[chosen.id,chosen.title,sourceIds(chosen),data.action_zun_links.map(l=>l.action_id),dirty,$('dialog').open]"
    )
    assert page.evaluate("links(chosen.id).every(l=>l.review_status==='needs_review')")
    page.locator(".zun").first.evaluate("e=>e.open=true")
    page.locator(".zun [data-do=edit]").first.click()
    page.fill("#edit-description", "Знать структуру контракта")
    page.fill("#edit-assessment", "Сверить два примера")
    click(page, "applyEdit")
    page.evaluate("select(chosen.parent_id,true)")
    click(page, "removeNode")
    assert "Проверить контракт заказа" in page.inner_text("dialog")
    click(page, "confirmRemove")
    assert page.evaluate("id=>!nodes.has(id)&&!links(id).length", aid)
    click(page, "undoMove")
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    assert page.evaluate("data.version") == version + 1
    assert page.evaluate("data.zun_items[0].description") == "Знать структуру контракта"
    assert page.evaluate("id=>api('/api/maps/'+id).then(x=>x.map)", mid) == original
    page.evaluate("id=>select(id,true)", aid)
    print("OK edit: diff, ZUN, delete and undo branch, original version unchanged")


def check_reviews(page):
    aid = page.evaluate("chosen.id")
    previous = page.evaluate("data")

    def review(link, status, comment):
        if link:
            page.locator(".zun").first.evaluate("e=>e.open=true")
        page.locator(
            ".zun [data-do=decision]" if link else '[data-do=decision][data-id=""]'
        ).first.click()
        page.select_option("#verdict", status)
        page.fill("#reviewer", "Проверяющий")
        if page.locator("#rechecked").count():
            page.check("#rechecked")
        page.fill("#comment", comment)
        click(page, "applyDecision")
        page.wait_for_selector("dialog", state="hidden")

    review(False, "approved", "Сверено с источником")
    review(True, "rejected", "Уточнить критерий")
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    assert page.evaluate(
        "chosen.review_status==='approved' && links(chosen.id)[0].review_status==='rejected'"
    )
    review(True, "approved", "Критерий подтверждён")
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    mid = page.evaluate("activeMapId")
    page.goto("http://127.0.0.1:8000/blueprint?map=" + mid)
    page.wait_for_function("id=>activeMapId===id", arg=mid)
    current = page.evaluate("data")
    link = current["action_zun_links"][0]
    history = link["review_history"]
    assert [r["status"] for r in history] == ["rejected", "approved"]
    assert [r["version"] for r in history] == [
        current["version"] - 1,
        current["version"],
    ]
    assert current["action_zun_links"][1:] == previous["action_zun_links"][1:]
    node = lambda m: next(n for n in m["nodes"] if n["id"] == aid)
    for key in ["evidence", "expert", "expert_review", "manual_evidence"]:
        assert node(current).get(key) == node(previous).get(key)
    assert node(current)["review_status"] == "approved"
    assert "Уточнить критерий" in page.locator("#info").text_content()
    malformed = json.loads(json.dumps(current))
    malformed["action_zun_links"][0]["review_history"][-1]["status"] = "unknown"
    malformed["version"] += 1
    reply = page.request.post(
        "http://127.0.0.1:8000/api/maps",
        data=dict(
            map=malformed,
            expected_version=current["version"],
            **{k: malformed[k] for k in ("research_id", "snapshot_id", "version")},
        ),
    )
    assert reply.status == 422 and "статус" in reply.text()
    page.evaluate("id=>select(nodes.get(id).parent_id,true)", aid)
    click(page, "moveTask")
    dest = page.input_value("#destination")
    click(page, "confirmMove")
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    page.goto("http://127.0.0.1:8000/blueprint?map=" + page.evaluate("activeMapId"))
    page.wait_for_function("v=>data.version===v", arg=current["version"] + 1)
    assert (
        page.evaluate("id=>nodes.get(nodes.get(id).parent_id).parent_id", aid) == dest
    )
    assert page.evaluate("data.action_zun_links") == current["action_zun_links"]
    assert page.evaluate("data.sources") == current["sources"]
    print(
        "OK decisions: separate node and link, two versions, history, unknown status, original proof and saved move"
    )


def check_manual(page):
    page.goto("http://127.0.0.1:8000/blueprint")
    click(page, "research")
    page.wait_for_selector("#records button")
    click(page, "snapshot")
    page.fill("#question", "Как проверяете контракт?")
    page.fill("#answer", "Сверяю HTTP-статус ответа с контрактом OpenAPI.")
    click(page, "compose")
    page.wait_for_selector("main:visible")
    assert page.evaluate(
        "data.interview.mode==='manual' && data.interview.messages[1].speaker==='specialist'"
    )
    print("OK manual interview and compose")


def check_scout(page):
    url = "http://127.0.0.1:8000/blueprint"
    page.goto(url)
    click(page, "research")
    page.wait_for_selector("#records button")
    state = {"status": "idle"}
    corpus = {"profession": "Data Analyst", "snapshot_id": None, "sources": []}

    def read(route):
        if "Data" in route.request.url:
            route.fulfill(json=corpus)
        else:
            route.continue_()

    page.route("**/scout/corpus?*", read)
    page.route("**/scout/status/**", lambda r: r.fulfill(json=state))
    page.route(
        "**/scout/search", lambda r: r.fulfill(json={"refresh_status": "running"})
    )

    def expect(text):
        page.wait_for_function(
            "t=>document.getElementById('progress')?.innerText.includes(t)", arg=text
        )

    page.select_option("#profession", "Data Analyst")
    expect("ещё нет снимка")
    assert page.locator("[data-do=snapshot]").is_disabled()
    assert not page.locator(".metrics").count()
    click(page, "agents")
    page.wait_for_selector("#content [role=status]")
    assert page.inner_text("nav .active") == "Интервью"
    assert "Data Analyst" in page.inner_text("#content")
    assert "нет источников" in page.inner_text("#content")
    with page.expect_response("**/scout/corpus?*"):
        click(page, "snapshot")
    page.wait_for_selector("#content [data-do=snapshot]")
    click(page, "research")
    expect("ещё нет снимка")
    if out := os.getenv("MODEUS_QA_OUT"):
        page.screenshot(path=str(Path(out) / "empty-scout.png"))
    click(page, "refresh")
    expect("Идёт сбор")
    corpus.update(snapshot_id="empty", excluded_count=0)
    state.update(status="completed")
    expect("Подходящих записей нет")
    assert page.locator(".metrics b").all_inner_texts() == ["0"] * 3
    for status, label in [("partial", "часть источников"), ("failed", "Ошибка сбора")]:
        state.update(status=status)
        click(page, "reloadSource")
        expect(label)
    assert "предыдущий снимок" in page.inner_text("#progress")
    page.route("**/scout/status/**", lambda r: r.abort())
    click(page, "reloadSource")
    expect("Повторить запрос")
    page.unroute("**/scout/status/**")
    page.unroute("**/scout/corpus?*")
    page.unroute("**/scout/search")
    waiting = []
    page.route("**/scout/corpus?*Python*", lambda r: waiting.append(r))
    with page.expect_request("**/scout/corpus?*Python*"):
        page.select_option("#profession", "Python Developer")
    page.select_option("#profession", "Java Developer")
    page.wait_for_function("selectedCorpus?.profession==='Java Developer'")
    waiting.pop().fulfill(json={"profession": "Python Developer", "sources": []})
    page.wait_for_timeout(100)
    assert page.evaluate("selectedCorpus.profession") == "Java Developer"
    page.unroute("**/scout/corpus?*Python*")
    print("OK Scout: idle, running, empty, partial, failed, network, stale response")


def check_recovery(page):
    before = page.evaluate("JSON.stringify(data)")
    assert json.loads(before)["version"] == 3
    other = page.context.new_page()
    other.set_default_timeout(6000)
    other.goto("http://127.0.0.1:8000/blueprint?map=" + page.evaluate("activeMapId"))
    other.wait_for_function("data.version===3")
    other.locator(".root .node-add").click()
    other.fill("#nodeName", "Черновик второй вкладки")
    click(other, "createNode")
    draft = other.evaluate("JSON.stringify(data)")
    click(page, "agents")
    for mode, expected in [
        ("network", "Нет связи"),
        ("503", "HTTP 503"),
        ("empty", "пустой результат"),
    ]:

        def failure(route):
            if mode == "network":
                route.abort()
            elif mode == "503":
                route.fulfill(status=503, json={})
            else:
                route.fulfill(json={"nodes": []})

        page.route("**/api/ai/compose", failure)
        click(page, "compose")
        page.wait_for_selector("#problem:visible")
        assert expected in page.inner_text("#problem"), page.inner_text("#problem")
        assert page.evaluate("JSON.stringify(data)") == before
        page.unroute("**/api/ai/compose")
    page.route("**/api/maps/map-*", lambda r: r.abort(), times=1)
    click(page, "compose")
    page.wait_for_function("!!work.pending && !busy")
    pending = page.evaluate("work.pending.id")
    assert page.evaluate("JSON.stringify(data)") == before
    click(page, "compose")
    page.wait_for_selector("main:visible")
    assert page.evaluate("activeMapId") == pending
    assert page.evaluate("data.version") == 4
    assert page.evaluate("data.action_zun_links?.length===3")
    with other.expect_response("**/api/maps") as response:
        click(other, "save")
    assert response.value.status == 409
    other.wait_for_selector("#error:visible")
    assert "Конфликт версий" in other.inner_text("#error")
    assert other.evaluate("dirty && JSON.stringify(data)") == draft
    other.close()
    print("OK parallel save: stale v3 rejected, draft intact")
    print("OK v3 intact after offline, 503, empty, lost read. Retry opened same v4")


def check_isolation(page):
    packs = {}
    for key in ["a", "b"]:
        m = page.evaluate("demo()")
        m.update(research_id=key, snapshot_id=key, scout_snapshot_id=key, version=1)
        m["sources"] = [{"source_id": "src", "snapshot_id": key, "text": "fixture"}]
        m["interview"] = {"messages": []}
        m["action_zun_links"][0]["action_id"] = "A1"
        m["action_zun_links"][0]["id"] = "link-" + key
        packs[key] = {"id": "map-" + key, "map": m}
    delays = []

    def intercept(route):
        key = route.request.url[-1]
        if key == "x":
            delays.append(route)
        else:
            route.fulfill(json=packs[key])

    page.route("**/api/maps/map-*", intercept)
    for key in ["a", "b", "a", "b"]:
        page.evaluate("key=>remote('map-'+key)", key)
        page.evaluate("select('A1',true)")
        assert page.evaluate("links(chosen.id)[0].id") == "link-" + key
        click(page, "agents")
        if page.input_value("#question"):
            assert page.input_value("#question") == "Вопрос " + key
            assert page.input_value("#answer") == "Ответ " + key
        else:
            assert not page.evaluate("drafts.has(draftKey(data))")
            page.fill("#question", "Вопрос " + key)
            page.fill("#answer", "Ответ " + key)
    with page.expect_request("**/api/maps/map-x"):
        page.evaluate("void remote('map-x')")
    page.evaluate("remote('map-a')")
    delays.pop().fulfill(json={**packs["b"], "id": "map-x"})
    page.wait_for_timeout(100)
    assert page.evaluate("data.research_id") == "a"
    page.unroute("**/api/maps/map-*")
    page.evaluate("markDirty()")
    click(page, "open")
    click(page, "demo")
    page.locator(".leave [value=cancel]").click()
    assert page.evaluate("dirty && data.research_id==='a'")
    click(page, "demo")
    page.locator(".leave [value=discard]").click()
    page.wait_for_function("!dirty")
    print("OK isolation: A1, two drafts, stale response, cancel/discard")


def record_trace(page):
    entries = []
    active = {}

    def started(req):
        path = urlsplit(req.url).path
        if not path.startswith(("/api/", "/scout/")):
            return
        path = "/".join(
            ":id" if part.startswith(("research-", "map-")) or len(part) > 24 else part
            for part in path.split("/")
        )
        entry = dict(method=req.method, path=path, start_ms=time.time_ns() // 1000000)
        entries.append(entry)
        active[req] = entry

    def finished(req):
        item = active.pop(req, None)
        if item is not None:
            response = req.response()
            item.update(
                end_ms=time.time_ns() // 1000000,
                status=response.status if response else "network",
            )

    page.on("request", started)
    page.on("requestfinished", finished)
    page.on("requestfailed", finished)
    return entries


def main():
    with (
        tempfile.TemporaryDirectory(prefix="modeus-check-") as tmp,
        sync_playwright() as pw,
    ):
        directory = Path(tmp)
        for name in ("frontend", "backend", "database", "Boyscout", "synthesizer"):
            shutil.copytree(
                ROOT / name,
                directory / name,
                ignore=shutil.ignore_patterns(
                    "*.db*", "__pycache__", ".env", "maps", ".pytest_cache"
                ),
            )
        shutil.copy(ROOT / "run_mvp1.py", directory)
        sys.path.insert(0, str(directory))
        from run_mvp1 import prepare_data, servers

        os.environ["MODEUS_AGENTS"] = "local"
        prepare_data()
        browser = pw.chromium.launch(
            channel=os.getenv("BROWSER_CHANNEL", "chrome"), headless=True
        )
        context = browser.new_context(viewport={"width": 1440, "height": 900})
        page = context.new_page()
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        try:
            check_offline(page, directory)
            check_frame(page)
            check_move(page)
            with servers():
                entries = record_trace(page)
                check_agent_navigation(page)
                check_home(page)
                check_live(page, directory)
                check_recovery(page)
                check_creation(page)
                check_edit(page)
                check_reviews(page)
                check_manual(page)
                check_scout(page)
                check_isolation(page)
                if out := os.getenv("MODEUS_QA_OUT"):
                    target = Path(out)
                    target.mkdir(parents=True, exist_ok=True)
                    (target / "requests.json").write_text(
                        json.dumps(entries, indent=2), encoding="utf-8"
                    )
                    shutil.copy(directory / "export.json", target / "map.json")
                    for width, height in [(1440, 900), (390, 844)]:
                        page.set_viewport_size({"width": width, "height": height})
                        click(page, "overview")
                        page.wait_for_timeout(180)
                        page.screenshot(path=str(target / f"map-{width}.png"))
            assert not errors, errors
        finally:
            browser.close()


if __name__ == "__main__":
    main()
