# Агенты и сборка карты · hackstiler

[Сводка и проверки](README.md) · [План по MVP](../plans/team-development/tasks/README.md)

Готово — 1 из 15. Частично — 12. Не сделано — 2.

## Предлагаемый порядок оставшихся задач

[№18](https://github.com/Kardailskii/modeusaristo-backlog/issues/18) → [№17](https://github.com/Kardailskii/modeusaristo-backlog/issues/17) → [№23](https://github.com/Kardailskii/modeusaristo-backlog/issues/23) → [№20](https://github.com/Kardailskii/modeusaristo-backlog/issues/20) → [№21](https://github.com/Kardailskii/modeusaristo-backlog/issues/21) → [№19](https://github.com/Kardailskii/modeusaristo-backlog/issues/19) → [№16](https://github.com/Kardailskii/modeusaristo-backlog/issues/16) → [№25](https://github.com/Kardailskii/modeusaristo-backlog/issues/25) → [№24](https://github.com/Kardailskii/modeusaristo-backlog/issues/24) → [№26](https://github.com/Kardailskii/modeusaristo-backlog/issues/26) → [№27](https://github.com/Kardailskii/modeusaristo-backlog/issues/27) → [№22](https://github.com/Kardailskii/modeusaristo-backlog/issues/22) → [№13](https://github.com/Kardailskii/modeusaristo-backlog/issues/13) → [№14](https://github.com/Kardailskii/modeusaristo-backlog/issues/14)

Начните с задачи №18. Сделать независимый вердикт с аргументом и ссылками. Проверить подтверждение, частичное подтверждение, противоречие и нехватку данных.

## Все задачи в порядке плана

### 01. Собрать вход Synthesizer

**Частично** · Этап 1.02 · [Задача №19](https://github.com/Kardailskii/modeusaristo-backlog/issues/19) · [Критерии](../plans/team-development/tasks/agents/AGENTS-07.md) · [Код](../../mvp1/backend/snapshot.py)

Сборка принимает профессию, идентификаторы исследования и снимка, интервью и утверждения. Контракт проверяет происхождение корпуса.

**Следующее действие** — Довести передачу независимых вердиктов Expert и проверить несовпадение ID на каждом этапе.

### 02. Доработать построение фактов

**Готово** · Этап 1.09 · [Задача №15](https://github.com/Kardailskii/modeusaristo-backlog/issues/15) · [Критерии](../plans/team-development/tasks/agents/AGENTS-03.md) · [Код](../../mvp1/backend/facts_builder.py)

Факты содержат фрагменты и ссылки на конкретные записи снимка. Тесты проверяют отсутствие фактов для неизвестного снимка.

**Регрессионная проверка** — Сохранять проверку чужих источников и версии фрагмента.

### 03. Доработать Persona Builder

**Частично** · Этап 1.10 · [Задача №16](https://github.com/Kardailskii/modeusaristo-backlog/issues/16) · [Критерии](../plans/team-development/tasks/agents/AGENTS-04.md) · [Код](../../mvp1/backend/agent_shaping.py)

Persona получает факты исследования, выдаёт границы роли, функции, гипотезы и пробелы. ID проверяются.

**Следующее действие** — Показать для каждой функции собственные основания и отдельно проверить поведение при недостатке фактов.

### 04. Доработать Interviewer

**Частично** · Этап 1.11 · [Задача №17](https://github.com/Kardailskii/modeusaristo-backlog/issues/17) · [Критерии](../plans/team-development/tasks/agents/AGENTS-05.md) · [Код](../../mvp1/backend/ollama_agents.py)

Interviewer получает историю и функции. Реализованы генерация вопросов, сохранение пар реплик и извлечение действий.

**Следующее действие** — Проверить последовательное углубление по условиям, ошибкам и критериям результата. Обеспечить завершение без повторов.

### 05. Реализовать сборку карты деятельности

**Частично** · Этап 1.12 · [Задача №20](https://github.com/Kardailskii/modeusaristo-backlog/issues/20) · [Критерии](../plans/team-development/tasks/agents/AGENTS-08.md) · [Код](../../mvp1/synthesizer/composer.py)

Synthesizer создаёт иерархию и связывает действия с репликами. Повторное интервью дополняет прежнюю карту.

**Следующее действие** — На контрольной ветви проверить полноту описания условий, инструментов, ошибок и контроля качества. Отделять общие фразы от наблюдаемых действий.

### 06. Реализовать проверку качества и экспорт

**Частично** · Этап 1.13 · [Задача №21](https://github.com/Kardailskii/modeusaristo-backlog/issues/21) · [Критерии](../plans/team-development/tasks/agents/AGENTS-09.md) · [Код](../../mvp1/synthesizer/quality_review.py)

Есть серверная оценка качества, вопросы методологу, экспорт JSON и Markdown, предложения ЗУН с обоснованием и проверкой.

**Следующее действие** — Проверить отчёт на дублях и неподтверждённых тезисах. Показать по каждому спорному выводу вердикт и конкретную цитату.

### 07. Восстановить связку FastAPI и n8n

**Частично** · Этап 2.08 · [Задача №13](https://github.com/Kardailskii/modeusaristo-backlog/issues/13) · [Критерии](../plans/team-development/tasks/agents/AGENTS-01.md) · [Код](../../mvp1/backend/n8n_client.py)

Есть клиент вебхуков и обработка разных форматов ответа. Рабочий запуск через Ollama проверен отдельно.

**Следующее действие** — Пройти живую цепочку из трёх вебхуков n8n и проверить недоступный сервис, таймаут и неверный JSON.

### 08. Добавить воспроизводимые workflow

**Частично** · Этап 2.09 · [Задача №14](https://github.com/Kardailskii/modeusaristo-backlog/issues/14) · [Критерии](../plans/team-development/tasks/agents/AGENTS-02.md) · [Код](../../mvp1/workflows/)

В сборке есть три экспорта workflow для Persona, Interviewer и Expert.

**Следующее действие** — Импортировать в чистый n8n, задать подключения без ключей в JSON и документировать воспроизводимый запуск.

### 09. Хранить состояние интервью

**Частично** · Этап 2.10 · [Задача №23](https://github.com/Kardailskii/modeusaristo-backlog/issues/23) · [Критерии](../plans/team-development/tasks/agents/AGENTS-11.md) · [Код](../../mvp1/frontend/blueprint/research.js)

В сохранённой карте есть диалог. Незавершённые ответы и черновики вкладки не имеют полноценного серверного хранения.

**Следующее действие** — Сохранять раунд, статус и идентификатор запроса до сборки карты. После перезапуска продолжить с той же реплики без дубликата.

### 10. Реализовать проверку утверждений в Expert

**Не сделано** · Этап 2.11 · [Задача №18](https://github.com/Kardailskii/modeusaristo-backlog/issues/18) · [Критерии](../plans/team-development/tasks/agents/AGENTS-06.md) · [Код](../../mvp1/backend/main.py)

Expert формирует ответ с ID источников. Проверка допустимости ID есть. Отдельная экспертиза утверждения по цитатам не реализована полностью.

**Следующее действие** — Сделать независимый вердикт с аргументом и ссылками. Проверить подтверждение, частичное подтверждение, противоречие и нехватку данных.

### 11. Поддержать комментарии методолога

**Частично** · Этап 2.18 · [Задача №25](https://github.com/Kardailskii/modeusaristo-backlog/issues/25) · [Критерии](../plans/team-development/tasks/agents/AGENTS-13.md) · [Код](../../mvp1/frontend/blueprint/research.js)

Редактор хранит автора и комментарий в версии карты. В запрос следующего вопроса эти данные отдельно не передаются.

**Следующее действие** — Передавать исправление в следующий раунд только по нужному узлу. Проверить, что отклонённая формулировка не возвращается.

### 12. Проверить агентов на нескольких профессиях

**Частично** · Этап 3.02 · [Задача №27](https://github.com/Kardailskii/modeusaristo-backlog/issues/27) · [Критерии](../plans/team-development/tasks/agents/AGENTS-15.md) · [Код](../../mvp1/check_mvp1.py)

Есть контрольный Python Developer, отрицательные проверки и локальный пример Backend. Полный протокол трёх профессий не подтверждён.

**Следующее действие** — Одинаково прогнать Python Developer, Java Developer и Data Analyst с пустым корпусом, недоступной моделью и испорченным ответом.

### 13. Доработать обработку противоречий

**Не сделано** · Этап 3.03 · [Задача №24](https://github.com/Kardailskii/modeusaristo-backlog/issues/24) · [Критерии](../plans/team-development/tasks/agents/AGENTS-12.md) · [Код](../../mvp1/synthesizer/composer.py)

Отслеживаются изменения цитат. Автоматический разбор противоположных свидетельств в рабочем сценарии не найден.

**Следующее действие** — Сохранить обе позиции с независимыми источниками и вывести уточняющий вопрос вместо произвольного выбора.

### 14. Добавить уровни квалификации

**Частично** · Этап 3.05 · [Задача №26](https://github.com/Kardailskii/modeusaristo-backlog/issues/26) · [Критерии](../plans/team-development/tasks/agents/AGENTS-14.md) · [Код](../../mvp1/backend/ollama_agents.py)

Уровень сохраняется в исследовании и карте. Сам выбор Junior, Middle или Senior не доказывает различие обязанностей.

**Следующее действие** — Передать уровень в Persona и Interviewer, показать обоснованные отличия самостоятельности либо отсутствие данных.

### 15. Сохранять версии автоматически собранных карт

**Частично** · Этап 3.06 · [Задача №22](https://github.com/Kardailskii/modeusaristo-backlog/issues/22) · [Критерии](../plans/team-development/tasks/agents/AGENTS-10.md) · [Код](../../mvp1/frontend/blueprint/research.js)

Blueprint сохраняет версии через отдельный запрос и открывает по ID. Проверена повторная сборка с сохранением старых связей.

**Следующее действие** — Прямой вызов compose сам версию не создаёт. Сделать автоматическую запись воспроизводимой для всех клиентов без зависимости от общего файла.
