"""Browser acceptance check in a disposable copy. No external API or real n8n."""

import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path = [p for p in sys.path if Path(p).resolve() != ROOT / "frontend"]


def click(page, action):
    page.locator(f'button[data-do="{action}"]:visible').first.click()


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
    page.wait_for_selector("#panel:visible")
    page.locator("#panel").click()
    assert "создания заказа" in page.inner_text("aside")
    page.set_viewport_size({"width": 1440, "height": 900})
    print("OK offline: graph, navigation, versions, broken parent, mobile")


def check_live(page, folder):
    page.goto("http://127.0.0.1:8000/blueprint")
    page.wait_for_selector('nav button[data-do="research"]')
    page.locator('nav button[data-do="research"]').click()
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
    click(page, "compose")
    page.wait_for_selector("main:visible")
    page.wait_for_function("!busy")
    auto_zun = page.locator(".zun").count()
    assert auto_zun >= 3, "После сборки карты агент не подобрал ЗУН"
    assert page.evaluate("(data.action_zun_links || []).every((l) => l.origin === 'agent')")
    assert "Синтетическое интервью" in page.inner_text("#info")
    assert "Источник не указан" not in page.inner_text("#info")
    quote = page.inner_text("#info h2")
    click(page, "linkSource")
    source_index=page.evaluate("data.sources.findIndex(s=>s.source_id===chosen.evidence.evidence_source_ids[0])")
    assert source_index>=0
    page.select_option("#record",str(source_index))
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
    assert page.locator(".zun").count() == auto_zun + 3
    manual_zun = page.locator(".zun").count()
    click(page, "save")
    page.wait_for_selector("dialog", state="hidden")
    page.reload()
    click(page, "open")
    click(page, "remote")
    page.wait_for_selector("dialog", state="hidden")
    assert page.locator(".zun").count() == manual_zun
    all_links = page.evaluate("(data.action_zun_links || []).length")
    assert all_links >= manual_zun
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
            assert len(exported["action_zun_links"]) == all_links
            assert (
                exported["sources"][0]["snapshot_id"] == exported["scout_snapshot_id"]
            )
            assert exported["interview"]["mode"] == "synthetic"
            assert exported["snapshot_id"]==exported["scout_snapshot_id"]
            action=next(n for n in exported["nodes"] if n["kind"]=="action")
            assert action["evidence"]["evidence_message_ids"]==["M2"]
            assert action["title"] in action["evidence"]["quotes"][0]
    print(
        "OK API: Scout, agent error + actual extractive agents, compose, auto + manual ZUN, quote, v2, JSON/Markdown"
    )


def check_append(page):
    before = page.evaluate("data")
    click(page, "agents")
    page.wait_for_selector("#question")
    assert page.inner_text("[data-do=compose]") == "Дополнить карту"
    page.fill("#question", "Как проверяете доступность сервера?")
    page.fill("#answer", "Проверяю доступность сервера через HTTP-запрос к служебному маршруту.")
    click(page, "compose")
    page.wait_for_function("!busy", timeout=25000)
    after = page.evaluate("data")
    assert after["version"] == before["version"] + 1
    prior = before["interview"]["messages"]
    current = after["interview"]["messages"]
    assert current[:len(prior)] == prior and len(current) == len(prior) + 2
    assert len({m["id"] for m in current}) == len(current)
    for key in ("sources", "zun_items", "action_zun_links"):
        assert all(item in after[key] for item in before[key])
    for n in before["nodes"]:
        restored = next(r for r in after["nodes"] if r["id"] == n["id"])
        assert restored["title"] == n["title"] and restored.get("parent_id") == n.get("parent_id")
    assert any(current[-1]["id"] in n.get("evidence", {}).get("evidence_message_ids", [])
               for n in after["nodes"] if n["kind"] == "action")
    click(page, "agents")
    click(page, "compose")
    page.wait_for_selector("#problem:visible")
    assert "уже в карте" in page.inner_text("#problem")
    assert page.evaluate("data.version") == after["version"]
    print("OK append: previous graph, ZUN, evidence, unique messages, no empty version")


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

        os.environ["MODEUS_AGENTS"]="local"
        prepare_data()
        browser = pw.chromium.launch(
            channel=os.getenv("BROWSER_CHANNEL", "chrome"), headless=True
        )
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        try:
            check_offline(page, directory)
            with servers():
                check_live(page, directory)
                check_append(page)
            assert not errors, errors
        finally:
            browser.close()


if __name__ == "__main__":
    main()
