# Отчёт по MVP1 (агентный конвейер и сборка описания)

**Дата:** 2026-12-16
**Ветка:** локальная `feature/agents-mvp1` (создана от `origin/feature/streamlit-interface`, коммит `a91a970`)
**Коммит MVP1:** `4ce21c9`
**Scope (задание):** AGENTS-07, AGENTS-03, AGENTS-04, AGENTS-05, AGENTS-08, AGENTS-09
**Статус тестов:** 33 пройдено (15 базовых + 18 новых). Push в удалённый репозиторий **не выполнялся** (стоящее правило).

Кратко о терминах:
- **Synthesizer** — сервис, который собирает «карту деятельности» профессии (дерево: профессия → функция → задача → действие).
- **Compose-пакет** — JSON, который фронтенд/бэкенд отправляют в Synthesizer для сборки карты.
- **facts_builder** — модуль бэкенда, собирающий «факты» о профессии из базы (вакансии, обсуждения, база знаний).
- **n8n-воркфлоу** — сценарии агентов (Persona Builder, Interviewer, Expert), которые в базовой ветке отсутствуют.

---

## Что сделано

### AGENTS-07 (issue #19) — входной пакет Synthesizer
**Где:** `synthesizer/schemas.py`, `synthesizer/main.py`, `synthesizer/examples/*.json`

- В `ComposeRequest` добавлены поля `research_id`, `snapshot_id`, `version` (привязка карты к исследованию и снимку данных).
- Добавлены структуры: `Evidence` (источники доказательств), `MapNode` (узел дерева), `PersonaDraft` (черновик персоны), `InterviewAssertion` (проверенное утверждение интервью).
- В `/compose` эти поля **пробрасываются** в итоговую карту и используются для версионирования: карта сохраняется в `synthesizer/data/maps/<research_id>/v<version>.json` (зеркало в `map.json` для `/export`).
- **Нормализация `scout.profession` в `{name}`**: функция `coerce_profession` исправляет дефект из отчёта (Scout мог вернуть `profession` как строку — `setdefault` её не перезаписывал). Теперь любая строка или отсутствие поля приводятся к `{"name": ...}`.
- Добавлены примеры пакетов: `compose_min.json` (минимальный) и `compose_full.json` (полный, с research_id/snapshot_id/version и базой знаний). Оба проверены тестами против схемы.
- **Тест на отсутствующее поле:** пакет без вакансий/обсуждений/базы знаний → ответ 200, один узел «профессия» + вопросы методологу (а не падение).

### AGENTS-03 (issue #15) — facts_builder
**Где:** `backend/facts_builder.py` (переписан), тест `synthesizer/tests/test_facts_builder.py`

- Каждый факт теперь структура: `fact_id` (уникальный ID) + `fragment` (текст-факт) + `source_link` (ссылка на источник в API бэкенда) + `evidence_ids` (ID источников).
- **Привязка к исследованию/снимку:** `build_facts(profession, research_id, snapshot_id)` — факты помечаются `research_id`/`snapshot_id`. Смена снимка автоматически отбрасывает чужие/устаревшие источники.
- **Отбрасывание чужих ID (reject foreign IDs):** факт отбрасывается, если его `evidence_ids` нет среди допустимых ID профессии (вакансия/обсуждение/база знаний). Счётчик `rejected_facts` в отчёте.
- **Пустой корпус:** если нет ни вакансий, ни обсуждений, ни базы знаний — возвращается `empty_corpus: true`, `facts: []`.
- Обратная совместимость с конвейером Persona сохранена: `n8n_client.get_facts` возвращает плоский список фактов.

### AGENTS-08 (issue #20) — дерево карты и маршрутизация через Backend
**Где:** `synthesizer/composer.py`, `backend/main.py`, `frontend/api.py`

- **Стабильные ID узлов в рамках версии:** `_stable_id(...)` — детерминированный хэш от входа, поэтому при повторной сборке те же узлы получают те же ID (ссылки доказательств и сравнение версий остаются корректными). Тест `test_stable_node_ids_within_version`.
- **Дерево profession→function→task→action:** сохранено поведение 7 узлов из базовых тестов; добавлена передача `persona` (функции) и `assertions` (утверждения) для расширения дерева.
- **Маршрутизация через Backend (исправление дефекта):** вместо мёртвого n8n-адреса `http://localhost:5678/webhook/compose` добавлен эндпоинт `POST /api/ai/compose` в бэкенде, который перенаправляет запрос в Synthesizer (`POST /compose`). Фронтенд `compose_via_n8n` теперь шлёт на бэкенд, а не в n8n.

### AGENTS-09 (issue #21) — проверка качества и экспорт
**Где:** `synthesizer/quality_review.py`, `synthesizer/main.py`

- В `quality_review` добавлена отдельная секция **«спорные утверждения» (`contested`)** — задачи/действия, требующие проверки методологом (нет подтверждения или доказательство устарело).
- **Обнаружение потерянных ссылок:** если `evidence` ссылается на ID источника/сообщения, отсутствующий в карте — выдаётся `missing_source_link` / `missing_message_link`.
- **Экспорт в Markdown** (`GET /export/markdown`): читаемое описание деятельности с обоснованиями (источники, цитаты), секциями «Качество», «Спорные утверждения», «Вопросы методологу».
- **JSON-экспорт** (`GET /export`) остаётся; карта содержит `version`, `research_id`, `snapshot_id`.
- Тесты: `test_quality_review_flags_contested_claims`, `test_quality_review_detects_missing_source_link`, `test_markdown_export_contains_rationales`.

### AGENTS-04 (#16) / AGENTS-05 (#17) — частично (только «формовка» пакетов на бэкенде)
**Где:** `backend/agent_shaping.py`, подключено в `backend/main.py` (`/api/ai/persona`, `/api/ai/question`)

- Добавлены чистые, тестируемые функции формирования/разбора пакетов:
  - `build_persona_request` / `normalize_persona_draft` — структурированный запрос (профессия + факты) и разбор ответа в `PersonaDraft` (роли/функции/гипотезы/пробелы).
  - `build_interviewer_request` / `normalize_interview_assertion` — запрос интервьюера с привязкой к функции и разбор ответа в `InterviewAssertion` (утверждение жёстко привязано к `question_id`).
- Тесты: `synthesizer/tests/test_agent_shaping.py`.
- Причина «частично» — см. раздел «Не сделано».

---

## Что НЕ сделано и почему

### 1. AGENTS-04 и AGENTS-05 не реализованы полностью (реальные агенты не подключены)
**Почему:** n8n-воркфлоу **Persona Builder** и **Interviewer** присутствуют только в ветке `participant-3` (`Interviewer_clean.json`, `Persona_Builder_clean.json`) и **отсутствуют** в базовой ветке `feature/streamlit-interface`, от которой сделан MVP1. Без этих сценариев бэкенд может лишь «сформировать и разобрать» пакет (это сделано — `backend/agent_shaping.py`), но реальный вызов агента вернёт 502 (n8n недоступен). Это за пределами кода агентов без самих воркфлоу.
**Что готово к подключению:** как только воркфлоу появятся в ветке, эндпоинты `/api/ai/persona` и `/api/ai/question` уже отправляют структурированные пакеты и корректно разбирают ответ в `PersonaDraft`/`InterviewAssertion`.

### 2. Живой end-to-end прогон (backend + synthesizer одновременно) не выполнялся
**Почему:** бэкенд не стартует из-за **предсуществующего дефекта P0(a)** (найден на этапе исследования, вне зоны агентов): `Boyscout/smartest_update.py` импортирует несуществующие модули `trudvsem_parcer_masss` / `forum_parcer`. Это дефект роли Scout/интеграции, а не агентов. Поэтому маршрутизация `/api/ai/compose` проверена через `TestClient` (изолированно), а не на живом поднятом бэкенде. Synthesizer сам по себе стартует и проверен полностью.

### 3. Запись карты в БД редактора и версионирование snapshot в БД
**Почему:** AGENTS-09 упоминает «version/snapshot», но в базовой ветке нет схемы/эндпоинта редактора для приёма карт. Сделано версионирование **файлов** (`data/maps/<research_id>/v<version>.json`) и метаданные `version`/`research_id`/`snapshot_id` внутри карты. Подключение к редактору — отдельная задача (вне MVP1).

### 4. Генерация research_id/snapshot_id вышестоящей системой
**Почему:** Synthesizer только **принимает** эти ID и прокидывает их. Реально они должны приходить от оркестратора (n8n-конвейер/фронтенд), которого в базовой ветке нет. Без него на проде ID брать неоткуда; в тестах/примерах они задаются явно.

### 5. Не исправлены дефекты P0(a/b/c) и Boyscount-несовместимость
**Почему:** это дефекты других ролей (Scout/интеграция/фронтенд) и вне scope MVP1 (AGENTS-07/03/04/05/08/09). Отмечены в исследовательском отчёте `RESEARCH_REPORT.md`. Исправление P0(b/c) и Boyscount-ветки потребовало бы правок вне зоны агентов.

### 6. Не выполнен push в GitHub
**Почему:** стоящее правило пользователя — не пушить без явного разрешения. Коммит сделан локально (`4ce21c9`).

---

## Дополнение: работа по ответам архитектурного документа (AGENTS-ARCHITECTURE-ANSWERS.md)

После получения ответов на 6 вопросов выполнен следующий объём (всё в рамках зоны разработчика агентов):

### research_id / snapshot_id теперь создаёт и хранит Backend (AGENTS-07, §1)
- В `database/db_manager.py` добавлены таблицы `researches` и `source_snapshots` (FK включены).
- Эндпоинты: `POST /api/researches` (создаёт `research_id`), `GET /api/researches/{id}`,
  `POST /api/researches/{id}/snapshots` (снимок из сохранённого корпуса или из тела),
  `GET /api/researches/{id}/snapshots/{sid}`.
- ID — UUID-строки, генерирует Backend, хранятся постоянно в SQLite.

### Карта сохраняется в SQLite с версионированием (AGENTS-09, §2)
- Таблица `activity_maps` (`id`, `research_id`, `snapshot_id`, `version UNIQUE(research_id,version)`,
  `map_json`, `created_at`) с FK на `source_snapshots`.
- Эндпоинты: `POST /api/maps` (валидация + сохранение новой версии), `GET /api/maps?research_id=`,
  `GET /api/maps/{map_id}`. Старая версия не перезаписывается.
- Это заменяет прежнее перезаписываемое `data/map.json` на надёжное хранилище.

### n8n-воркфлоу Persona/Interviewer перенесены и согласованы (AGENTS-04/05, §3)
- Файлы `workflows/Persona_Builder_clean.json` и `workflows/Interviewer_clean.json`
  скопированы из ветки `participant-3` в рабочую ветку.
- `backend/n8n_client.py` приведён к согласованному контракту: Persona → `/webhook/persona`,
  Interviewer → `/webhook/interviewer-next` (было UUID), толерантный разбор как `{ok,data}`,
  так и «сырого» ответа воркфлоу.
- Бэкенд-эндпоинты `/api/ai/persona` и `/api/ai/question` толерантно разбирают оба формата
  и валидируют Persona по схеме (`normalize_persona_draft`).

### Стабильные ID узлов (§2) — уже закрыто на этапе MVP1
`composer.py` использует детерминированный `_stable_id`, поэтому ID узлов сохраняются
между сборками и при редактировании (ссылки на ЗУН/доказательства не рвутся).

### Что НЕ сделано (остаётся)
- **P0(a)** в `Boyscout/smartest_update.py` — зона Scout-разработчика (Rodidjan), не трогал.
- **Живой прогон n8n+Ollama** (Qwen 2.5 3B) в песочнице недоступен; поэтому Persona/Interviewer
  проверены на уровне контракта (мок-ответы), а не реальным LLM-вызовом.
- **Синтетический ответ эксперта** (`/webhook/persona/respond`) и полноценная проверка утверждений
  независимым Expert — в MVP 2 (согласно §5).
- **Push / PR** не выполнен (нужно разрешение владельца/тимлида, §6).

---

## Как проверить (для пользователя)
```bash
cd /home/user/research/main
pip install fastapi pydantic httpx pytest requests
python -m pytest synthesizer/tests -q
# 42 passed
```
Поднять только Synthesizer (стартует): `uvicorn synthesizer.main:app --port 8001`. Эндпоинты: `/compose`, `/export`, `/export/markdown`, `/health`.
Поднять бэкенд (требует исправления P0(a) для живого Scout): `uvicorn backend.main:app --port 8000`.
Эндпоинты исследований/карт: `/api/researches*`, `/api/maps*`.

## Файлы, затронутые в MVP1
- `synthesizer/schemas.py` — ComposeRequest + Evidence/MapNode/PersonaDraft/InterviewAssertion
- `synthesizer/main.py` — /compose (research_id/snapshot_id/version, нормализация profession), /export/markdown
- `synthesizer/composer.py` — стабильные ID, дерево, приём persona/assertions
- `synthesizer/quality_review.py` — секция contested + потерянные ссылки
- `backend/facts_builder.py` — факт=ID+фрагмент+ссылка, scope, reject foreign IDs, empty corpus
- `backend/agent_shaping.py` (новый) — формовка пакетов Persona/Interviewer
- `backend/main.py` — /api/ai/compose (маршрутизация), shaping в /api/ai/persona и /api/ai/question
- `backend/n8n_client.py` — get_facts с test_mode
- `frontend/api.py` — compose_via_n8n через бэкенд
- `synthesizer/examples/compose_min.json`, `compose_full.json` — примеры пакетов
- Тесты: `test_synthesizer_mvp1.py`, `test_facts_builder.py`, `test_agent_shaping.py`
