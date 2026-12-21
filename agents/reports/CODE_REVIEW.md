# Code Review — MVP1 агентного конвейера (AGENTS-07/03/04/05/08/09)

**Ревьюер:** разработчик агентов (self-review + сверка с `AGENTS-ARCHITECTURE-ANSWERS.md`)
**Ветка:** `feature/agents` (локальная, от `origin/feature/streamlit-interface` `a91a970`)
**Коммиты:** `4ce21c9` (MVP1), `68065b8` (research/snapshot IDs, activity_maps, n8n-миграция)
**Объём:** 19 файлов, +2153 / −299, 42 теста (зелёные)

Цель ревью — оценить соответствие контракту из архитектурного документа, выявить риски и сформулировать условия для merge/PR.

---

## 1. Общая оценка

**Статус: можно принимать в виде PR после устранения замечаний «должно быть» (см. раздел 6).** Ядро (Synthesizer, facts_builder, API хранения, миграция воркфлоу) реализовано и покрыто тестами. Главные риски не в самом коде, а в окружении: P0(a) в Boyscount блокирует живой старт бэкенда, а реальный прогон Persona/Interviewer требует поднятого n8n+Ollama, которого в песочнице нет.

---

## 2. Ревью по модулям

### `synthesizer/schemas.py`
- Добавлены `Evidence`, `MapNode`, `PersonaDraft`, `InterviewAssertion`; `ComposeRequest` расширен `research_id`/`snapshot_id`/`version`.
- `PersonaDraft.role_boundaries` приведён к `list[str]` (исправлен тип с `str`) — корректно.
- **Замечание:** `MapNode` и `Evidence` описаны в схеме, но используются в коде как обычные dict'ы, а не как pydantic-модели при валидации. Это ок для совместимости с `validator.py` (там ожидаются dict), но означает, что схема — документация/контракт, а не жёсткая валидация входа. Принять, но учесть при переходе на pydantic-валидацию в MVP2.

### `synthesizer/composer.py`
- **Плюс:** детерминированный `_stable_id` (sha1 от входа) даёт стабильные ID узлов между сборками — закрывает требование архитектурного документа §2 (редактирование узла сохраняет ID, ссылки ЗУН/доказательств не рвутся).
- Дерево `profессия→функция→задача→действие` собирается; функции от Persona имеют приоритет над эвристикой.
- **Риск:** обнаружение действий — регэксп-эвристика по ключевым словам (`изучаю логи`, `исправляю код` …). Для реальных профессий вне IT покрытие слабое; действия могут не генерироваться. Допустимо для MVP1 (методолог дозаполняет), но нужен план расширения в MVP2.
- **Риск:** ID узла зависят только от `profession` + содержимого, без привязки к `snapshot_id`. Две карты разных снимков одной профессии могут иметь совпадающие ID узлов. Безопасно, т.к. карты хранятся отдельными строками `activity_maps`, но при будущем объединении деревьев в один граф — нужен префикс снимка. Отметить в MVP2.

### `synthesizer/main.py`
- `/compose` корректно пробрасывает `research_id`/`snapshot_id`/`version`, нормализует `scout.profession` в `{name}` (исправление дефекта из отчёта), пишет версию в `data/maps/<rid>/v<ver>.json` и зеркало `map.json`.
- Добавлен `/export/markdown` — читаемое описание с обоснованиями, секциями «Качество», «Спорные утверждения», «Вопросы методологу».
- **Замечание:** `load_previous_map` при `research_id=None` падает на `MAP_PATH`, при `research_id` заданном — на `MAP_ROOT/<rid>/v<ver>.json`. Логика версий рабочая, но `compare_with_previous_map` срабатывает только если предыдущая карта физически лежит в `MAP_ROOT`; сохранение в SQLite (`/api/maps`) и файловое зеркало пока не синхронизированы. Нужно решить, является ли SQLite единственным источником правды (рекомендую да — тогда файловое зеркало можно сделать опциональным экспортом).

### `synthesizer/quality_review.py`
- Добавлена секция `contested` (задачи/действия, требующие проверки) и обнаружение потерянных ссылок (`missing_source_link`/`missing_message_link`).
- **Замечание:** свежесобранная карта имеет `review_status="needs_review"` на всех узлах → в `contested` попадёт почти всё. Это ожидаемо (карта требует ревью методолога), но фронтенд/редактор должен это правильно интерпретировать (не «всё красное», а «ожидает проверки»).

### `backend/facts_builder.py` (AGENTS-03)
- Факт = `fact_id`+`fragment`+`source_link`+`evidence_ids`; привязка к `research_id`/`snapshot_id`; отбрасывание чужих ID; `empty_corpus`.
- `source_link` резолвится в эндпоинты бэкенда (`/api/professions/{p}/vacancies` и т.п.) — хорошо, ссылка живая внутри API.
- **Плюс:** `test_mode` добавлен, тесты идут на реальном `sqlite_payload.json`.
- **Риск:** `rejected_facts` считается только когда `evidence_id` нет в `valid_source_ids`. Так как ID генерируются из загруженных источников, в штатном потоке отбрасываний не бывает; проверка «чужих ID» эффективно срабатывает только при внешнем переиспользовании фактов. Принять, но добавить тест с искусственно «чужим» ID для гарантии (см. раздел 6).

### `backend/agent_shaping.py` (AGENTS-04/05)
- Чистые, тестируемые функции `build_persona_request`/`normalize_persona_draft`, `build_interviewer_request`/`normalize_interview_assertion`.
- Это именно «backend-форма» пакетов — ровно то, что допустимо без самих n8n-воркфлоу. Хорошо изолировано, покрыто тестами.

### `backend/n8n_client.py` (AGENTS-04/05, §3)
- URL приведены к контракту: Persona → `/webhook/persona`, Interviewer → `/webhook/interviewer-next` (было UUID). Добавлен `_extract`, толерирующий и `{ok,data}`, и «сырой» ответ.
- **Риск (должно быть исправлено):** `_post` теперь считает ответ успешным, если в нём нет явного `ok:false`. Если n8n вернёт `{"error": "..."}` без `ok`, клиент посчитает это успехом и упадёт позже при разборе. Рекомендую: считать успехом только при `ok is True` ИЛИ при отсутствии ключа `ok` **и** наличии ожидаемого поля (`persona`/`question`). Либо явно требовать от воркфлоу обёртку `{ok:true, data:{...}}` (что и предписано документом §3) и тогда вернуть строгую проверку.

### `backend/main.py`
- Добавлены таблицы-операции и эндпоинты `/api/researches*`, `/api/maps*`. FK включены на уровне соединения (`PRAGMA foreign_keys=ON` в `get_connection`) — проверено тестом (нарушение FK → 422).
- `/api/ai/compose` корректно маршрутизирует в Synthesizer вместо мёртвого n8n `/webhook/compose`.
- `/api/ai/persona` и `/api/ai/question` толерантно разбирают оба формата и валидируют Persona.
- **Риск (должно быть исправлено):** в `save_map_endpoint` перехват `sqlite3.IntegrityError` — ок, но более широкий `except Exception` я заменил на узкий `sqlite3.IntegrityError` (хорошо). При этом другие ошибки записи (диск/переполнение) уйдут в 500 — приемлемо.
- **Риск:** `get_research_endpoint` и `create_snapshot_endpoint` не проверяют принадлежность снимка исследованию перед выдачей — но создание снимка жёстко привязано к `research_id`, поэтому FK гарантирует целостность. Ок.
- **Находка (должно быть исправлено):** отсутствует `backend/requirements.txt`; бэкенд импортирует `requests` (через `n8n_client`) и `fastapi`/`pydantic`/`httpx`, но ни один requirements-файл не объявляет `requests`. Деплой без `pip install requests` упадёт на импорте (именно это и наблюдалось при проверке — «полный импорт остановился из-за отсутствующего requests»). **Действие:** добавить `backend/requirements.txt` с `fastapi`, `pydantic`, `httpx`, `requests`.

### `database/db_manager.py`
- Таблицы `researches`, `source_snapshots`, `activity_maps` добавлены в `init_db`; CRUD-функции добавлены в конец модуля.
- `activity_maps` имеет `UNIQUE(research_id, version)` и составной FK на `source_snapshots(research_id, id)` — точно по контракту §2.
- **Плюс:** версионность и сохранение предыдущих версий реализованы на уровне БД, а не файла.
- **Замечание:** `save_activity_map` генерирует `map_id` внутри функции (`map-<uuid>`). Если вызывающий хочет детерминированный ID — нужно выносить генерацию наружу. Для MVP1 ок.

### `frontend/api.py`
- `compose_via_n8n` перенаправлена на `/api/ai/compose` бэкенда (вместо мёртвого n8n). Добавлены `research_id`/`snapshot_id`/`version`.
- **Замечание:** оставлена мёртвая константа `N8N_WEBHOOK_URL` — косметика, удалить при чистке.

### `workflows/*.json` (AGENTS-04/05, §3)
- Перенесены `Persona_Builder_clean.json` и `Interviewer_clean.json` из `participant-3`. Пути воркфлоу подтверждены: Persona → `persona`, Interviewer → `interviewer-next`.
- **Должно быть сделано (вне песочницы):** в воркфлоу Interviewer Response-узел должен возвращать `{ok:true, data:{question:...}}` (сейчас, по документу, возвращает сырой `{question:...}`). Клиент это толерирует, но для единообразия лучше привести воркфлоу к контракту. Persona-воркфлоу должен оборачивать JSON LLM в `{ok:true, data:{persona:...}}`.

### Тесты
- `test_composer.py` (15 базовых) — не сломаны.
- `test_synthesizer_mvp1.py`, `test_facts_builder.py`, `test_agent_shaping.py` — новые, покрывают AGENTS-07/03/04/05/08/09.
- `test_backend_api.py`, `test_backend_agents.py` — новые, покрывают API исследований/карт и агентные эндпоинты (с моками n8n).
- **Оценка:** покрытие адекватное для MVP1. **Пробел:** нет теста на «чужой evidence_id» в facts_builder (реальное отбрасывание) и нет интеграционного теста «compose → /api/maps → get_map» сквозь один flow.

---

## 3. Соответствие контракту `AGENTS-ARCHITECTURE-ANSWERS.md`

| Пункт документа | Статус | Где |
|---|---|---|
| §1 research_id/snapshot_id (UUID, SQLite) | ✅ | `db_manager.py`, `/api/researches*`, `/api/researches/{id}/snapshots` |
| §2 activity_maps (SQLite, версии, FK) | ✅ | `activity_maps`, `/api/maps*` |
| §2 стабильные ID узлов | ✅ | `composer._stable_id` |
| §3 миграция воркфлоу Persona/Interviewer | ✅ (файлы) | `workflows/*.json` |
| §3 контракт `{ok,data}` / interviewer-next | ✅ (клиент) | `n8n_client.py`, `backend/main.py` |
| §3 валидация Persona по схеме | ✅ | `agent_shaping.normalize_persona_draft` |
| §4 P0(a) Boyscount | ⛔ вне зоны (Rodidjan/Scout) | — |
| §5 порядок MVP1→MVP2 | ⏳ частично (MVP1 готов) | — |
| §6 push/PR в `feature/streamlit-interface` | ⏳ ждёт разрешения | — |

---

## 4. Что сделано хорошо
- Чёткое разделение: детерминированная сборка и проверка — в Python (Synthesizer), «разум» LLM — в n8n.
- Тесты идут на реальном `sqlite_payload.json`, а не на заглушках.
- Толерантный разбор ответов n8n снижает хрупкость интеграции.
- Версионность и FK реализованы на уровне БД, а не файла.

## 5. Риски
1. **P0(a) Boyscount** блокирует живой старт бэкенда (вне моей зоны).
2. **Нет `backend/requirements.txt`** и `requests` не объявлен — деплой упадёт (находимка).
3. **Живой прогон Persona/Interviewer** не проверен: песочница без n8n+Ollama; проверен только контракт (моки).
4. **Heuristic-действия** composer'а слабы вне IT-профессий.
5. **Две системы хранения** карты (файл + SQLite) пока не синхронизированы семантически.

## 6. Что нужно сделать перед merge (должно быть)
1. Добавить `backend/requirements.txt` (`fastapi`, `pydantic`, `httpx`, `requests`).
2. Уточнить `_post` в `n8n_client.py`: либо строго требовать `{ok:true, data:{...}}` от воркфлоу, либо валидировать наличие ожидаемого поля при «сыром» ответе (не считать любой ответ без `ok:false` успехом).
3. Привести Response-узлы перенесённых воркфлоу к обёртке `{ok:true, data:{...}}` (Persona → `persona`, Interviewer → `question`).
4. Добавить тест: facts_builder отбрасывает факт с искусственно «чужим» `evidence_id`.
5. Добавить сквозной тест `compose → POST /api/maps → GET /api/maps/{id}` в одном flow.
6. (Косметика) удалить мёртвую `N8N_WEBHOOK_URL` в `frontend/api.py`.

## 7. Что осталось на MVP2
- Синтетический ответ Expert (`/webhook/persona/respond`) и независимая проверка утверждений.
- Автоматическое формирование и проверка ЗУН (BLUEPRINT-01/07), хранение состояния интервью, методологическая правка.
- Объединение файлового зеркала и SQLite в единый источник правды.
- Расширение эвристик действий для не-IT профессий.

---
*Подробности по объёму работ и блокерам — в `MVP1_REPORT.md`. Патч и исходники — в `mvp1.patch` / `source/`.*
