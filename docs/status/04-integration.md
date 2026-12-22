# Интеграция и проверки · ответственный не указан

[Сводка и проверки](README.md) · [План по MVP](../plans/team-development/tasks/README.md)

Готово — 0 из 6. Частично — 5. Не сделано — 1.

## Предлагаемый порядок оставшихся задач

[№41](https://github.com/Kardailskii/modeusaristo-backlog/issues/41) → [№42](https://github.com/Kardailskii/modeusaristo-backlog/issues/42) → [№43](https://github.com/Kardailskii/modeusaristo-backlog/issues/43) → [№44](https://github.com/Kardailskii/modeusaristo-backlog/issues/44) → [№40](https://github.com/Kardailskii/modeusaristo-backlog/issues/40) → [№45](https://github.com/Kardailskii/modeusaristo-backlog/issues/45)

Начните с задачи №41. Закрепить реальные фрагменты вакансии и обсуждения с ожидаемыми связями. Учебный набор не считать свидетельством практики.

## Все задачи в порядке плана

### 01. Сделать единый запуск проекта

**Частично** · Этап 1.01 · [Задача №40](https://github.com/Kardailskii/modeusaristo-backlog/issues/40) · [Критерии](../plans/team-development/tasks/integration/INTEGRATION-01.md) · [Код](../../mvp1/run_mvp1.py)

Единый запуск поднимает API, Synthesizer, Blueprint и Streamlit. Есть локальные режимы и Ollama.

**Следующее действие** — Описать и воспроизвести единый запуск с настоящим n8n и проверкой готовности вебхуков.

### 02. Подготовить контрольное исследование Python Developer

**Частично** · Этап 1.03 · [Задача №41](https://github.com/Kardailskii/modeusaristo-backlog/issues/41) · [Критерии](../plans/team-development/tasks/integration/INTEGRATION-02.md) · [Код](../../mvp1/data/python-control-v1.json)

Есть учебный контрольный набор Python и отдельный прогон на сохранённых данных Scout.

**Следующее действие** — Закрепить реальные фрагменты вакансии и обсуждения с ожидаемыми связями. Учебный набор не считать свидетельством практики.

### 03. Автоматизировать проверку стыков

**Частично** · Этап 1.15 · [Задача №42](https://github.com/Kardailskii/modeusaristo-backlog/issues/42) · [Критерии](../plans/team-development/tasks/integration/INTEGRATION-03.md) · [Код](../../mvp1/synthesizer/tests/test_integration_control.py)

Есть контрольный тест цепочки от источника до ЗУН, проверки API, повторного запуска и браузера.

**Следующее действие** — Включить обязательную проверку хотя бы одной подтверждённой связи действия с источником на реальном примере и живой сценарий n8n.

### 04. Написать сквозную проверку Blueprint

**Частично** · Этап 2.19 · [Задача №43](https://github.com/Kardailskii/modeusaristo-backlog/issues/43) · [Критерии](../plans/team-development/tasks/integration/INTEGRATION-04.md) · [Код](../../mvp1/frontend/check_blueprint.py)

Chrome проверяет выбор цитаты, ЗУН, сохранение, повторное открытие и дополнение карты без потери ветвей.

**Следующее действие** — В одном тесте перенести задачу между функциями и перепроверить ID действия, цитату, ссылку на ЗУН и решение после открытия новой версии.

### 05. Реализовать сравнение качества двух сборок

**Частично** · Этап 3.10 · [Задача №44](https://github.com/Kardailskii/modeusaristo-backlog/issues/44) · [Критерии](../plans/team-development/tasks/integration/INTEGRATION-05.md) · [Код](../../mvp1/frontend/blueprint/research.js)

В интерфейсе есть сравнение версий, отчёт о качестве и покрытие действий ЗУН.

**Следующее действие** — Автоматически сравнить две сборки одного снимка и показать потерю источника, утверждённого ЗУН или изменение статуса.

### 06. Подключить проверки к GitHub Actions

**Не сделано** · Этап 3.11 · [Задача №45](https://github.com/Kardailskii/modeusaristo-backlog/issues/45) · [Критерии](../plans/team-development/tasks/integration/INTEGRATION-06.md) · [Код](../../mvp1/check_mvp1.py)

В репозитории отсутствует процесс GitHub Actions для этой сборки.

**Следующее действие** — На PR запускать быстрые проверки и публиковать обезличенный отчёт. Отдельно добавить ручной запуск с n8n и моделью.
