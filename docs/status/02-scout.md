# Парсеры и источники · Rodidjan

[Сводка и проверки](README.md) · [План по MVP](../plans/team-development/tasks/README.md)

Готово — 7 из 12. Частично — 4. Не сделано — 1.

## Предлагаемый порядок оставшихся задач

[№8](https://github.com/Kardailskii/modeusaristo-backlog/issues/8) → [№9](https://github.com/Kardailskii/modeusaristo-backlog/issues/9) → [№6](https://github.com/Kardailskii/modeusaristo-backlog/issues/6) → [№11](https://github.com/Kardailskii/modeusaristo-backlog/issues/11) → [№10](https://github.com/Kardailskii/modeusaristo-backlog/issues/10)

Начните с задачи №8. Разделить состояние по площадкам. Проверить сценарий, когда Habr обновился, а вакансии доступны только из прошлого снимка.

## Все задачи в порядке плана

### 01. Унифицировать запись источника

**Готово** · Этап 1.06 · [Задача №4](https://github.com/Kardailskii/modeusaristo-backlog/issues/4) · [Критерии](../plans/team-development/tasks/scout/SCOUT-04.md) · [Код](../../mvp1/Boyscout/corpus.py)

Записи корпуса содержат ID, тип, профессию, версию, исходный текст и происхождение. Факты читают эти поля.

**Регрессионная проверка** — Проверять этот контракт для каждого нового источника.

### 02. Сохранять снимок исходных данных исследования

**Готово** · Этап 1.07 · [Задача №12](https://github.com/Kardailskii/modeusaristo-backlog/issues/12) · [Критерии](../plans/team-development/tasks/scout/SCOUT-12.md) · [Код](../../mvp1/Boyscout/test_corpus.py)

Снимок привязывается к исследованию. Проверено чтение прежней цитаты после обновления и отклонение чужого снимка.

**Регрессионная проверка** — При повторном сборе сохранять исходную версию цитаты.

### 03. Выдать корпус исследования через Backend

**Готово** · Этап 1.08 · [Задача №7](https://github.com/Kardailskii/modeusaristo-backlog/issues/7) · [Критерии](../plans/team-development/tasks/scout/SCOUT-07.md) · [Код](../../mvp1/Boyscout/corpus_api.py)

API выдаёт подборку и отдельный источник. Неверные ID и версии отклоняются, сохранённый фрагмент доступен после перезапуска.

**Регрессионная проверка** — Контролировать ответы 404 и отличие отсутствия записей от недоступности БД.

### 04. Восстановить запуск Smart Update

**Готово** · Этап 2.01 · [Задача №1](https://github.com/Kardailskii/modeusaristo-backlog/issues/1) · [Критерии](../plans/team-development/tasks/scout/SCOUT-01.md) · [Код](../../mvp1/Boyscout/test_scout.py)

Smart Update запускается через API, есть принудительный запуск и восстановление после ошибки.

**Регрессионная проверка** — При изменении импортов повторять тесты запуска и отказа.

### 05. Разобрать и унифицировать два парсера вакансий

**Готово** · Этап 2.02 · [Задача №2](https://github.com/Kardailskii/modeusaristo-backlog/issues/2) · [Критерии](../plans/team-development/tasks/scout/SCOUT-02.md) · [Код](../../mvp1/Boyscout/trudvsem_parcer_masss.py)

Массовый сбор использует общий клиент «Работы России». Проверены повтор запроса, страницы и продолжение с позиции.

**Регрессионная проверка** — Сохранять единый путь при изменении пагинации.

### 06. Доработать парсер Хабр Q&A

**Готово** · Этап 2.03 · [Задача №3](https://github.com/Kardailskii/modeusaristo-backlog/issues/3) · [Критерии](../plans/team-development/tasks/scout/SCOUT-03.md) · [Код](../../mvp1/Boyscout/forum_parcer.py)

RSS дополняется страницей вопроса и ответами. Ограничения доступа и недоступные ответы получают отдельные статусы.

**Регрессионная проверка** — При смене вёрстки обновить тест разбора страницы.

### 07. Доработать импорт и удаление дублей

**Готово** · Этап 2.04 · [Задача №5](https://github.com/Kardailskii/modeusaristo-backlog/issues/5) · [Критерии](../plans/team-development/tasks/scout/SCOUT-05.md) · [Код](../../mvp1/synthesizer/tests/test_integration_control.py)

Есть нормализация и дедупликация, исходные записи и причины отбраковки сохраняются. Повторный импорт входит в контрольный тест.

**Регрессионная проверка** — Повторять импорт контрольного набора дважды после изменений.

### 08. Реализовать инкрементальное обновление

**Частично** · Этап 2.05 · [Задача №8](https://github.com/Kardailskii/modeusaristo-backlog/issues/8) · [Критерии](../plans/team-development/tasks/scout/SCOUT-08.md) · [Код](../../mvp1/Boyscout/smartest_update.py)

Есть время обновления по профессии, повторный запуск и сохранение последней успешной подборки.

**Следующее действие** — Разделить состояние по площадкам. Проверить сценарий, когда Habr обновился, а вакансии доступны только из прошлого снимка.

### 09. Добавить отчёт о качестве выборки

**Частично** · Этап 2.06 · [Задача №9](https://github.com/Kardailskii/modeusaristo-backlog/issues/9) · [Критерии](../plans/team-development/tasks/scout/SCOUT-09.md) · [Код](../../mvp1/Boyscout/BoyScout_AI.py)

Есть диагностика отбраковки, исходные записи и агрегаты на экране парсера.

**Следующее действие** — Выдать по каждой площадке полученные, новые, обновлённые, повторные и исключённые записи с причинами. Сверить суммы с исходными данными.

### 10. Вернуть исходные фрагменты в BoyScout AI

**Частично** · Этап 2.07 · [Задача №6](https://github.com/Kardailskii/modeusaristo-backlog/issues/6) · [Критерии](../plans/team-development/tasks/scout/SCOUT-06.md) · [Код](../../mvp1/Boyscout/BoyScout_AI.py)

Поля вакансий и обсуждений нормализуются, повторяющиеся фрагменты удаляются перед сводкой.

**Следующее действие** — Проверить реальный запрос к Qwen на двух типах записей и обратную связь каждого вывода с исходным фрагментом.

### 11. Вынести поисковые профили профессий

**Частично** · Этап 3.01 · [Задача №11](https://github.com/Kardailskii/modeusaristo-backlog/issues/11) · [Критерии](../plans/team-development/tasks/scout/SCOUT-11.md) · [Код](../../mvp1/Boyscout/professions.py)

Есть реестр профессий, поисковые запросы и теги. Интерфейс всё ещё добавляет часть профессий вручную.

**Следующее действие** — Перевести все списки на реестр. Для трёх пилотных профессий проверить релевантные и посторонние записи.

### 12. Подключить OpenAlex к модели источников

**Не сделано** · Этап 3.04 · [Задача №10](https://github.com/Kardailskii/modeusaristo-backlog/issues/10) · [Критерии](../plans/team-development/tasks/scout/SCOUT-10.md) · [Код](../../mvp1/Boyscout/corpus_api.py)

В рабочем корпусе и сборке используются вакансии и обсуждения. Прежняя выгрузка публикаций не входит в этот путь.

**Следующее действие** — Подключить OpenAlex, устранить повторы по DOI и ID, провести одну публикацию от снимка до цитаты в карте.
