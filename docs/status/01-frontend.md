# Интерфейс и редактор · ivankhlopunov

[Сводка и проверки](README.md) · [План по MVP](../plans/team-development/tasks/README.md)

Готово — 6 из 12. Частично — 6. Не сделано — 0.

## Предлагаемый порядок оставшихся задач

[№32](https://github.com/Kardailskii/modeusaristo-backlog/issues/32) → [№36](https://github.com/Kardailskii/modeusaristo-backlog/issues/36) → [№37](https://github.com/Kardailskii/modeusaristo-backlog/issues/37) → [№38](https://github.com/Kardailskii/modeusaristo-backlog/issues/38) → [№34](https://github.com/Kardailskii/modeusaristo-backlog/issues/34) → [№35](https://github.com/Kardailskii/modeusaristo-backlog/issues/35)

Начните с задачи №32. В основной ветке автоматизировать два исследования с одинаковым ID действия, разными черновиками и задержанным ответом.

## Все задачи в порядке плана

### 01. Согласовать формат карты и начать редактор на примере

**Готово** · Этап 1.04 · [Задача №28](https://github.com/Kardailskii/modeusaristo-backlog/issues/28) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-01.md) · [Код](../../mvp1/frontend/blueprint/demo.json)

Есть согласованный JSON, автономный пример и редактор с деревом и связанными ЗУН. Браузер открывает пример и отвергает сломанного родителя.

**Регрессионная проверка** — После изменения схемы прогонять автономный тест.

### 02. Реализовать навигацию по карте

**Готово** · Этап 1.05 · [Задача №29](https://github.com/Kardailskii/modeusaristo-backlog/issues/29) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-02.md) · [Код](../../mvp1/frontend/blueprint/map.js)

Работают сворачивание, поиск, путь, панорамирование, масштаб и восстановление выбора. Проверены переходы и мобильный инспектор.

**Регрессионная проверка** — Дополнительно проверять длинные ветви при изменении масштаба.

### 03. Реализовать просмотр обоснования

**Готово** · Этап 1.14 · [Задача №30](https://github.com/Kardailskii/modeusaristo-backlog/issues/30) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-03.md) · [Код](../../mvp1/frontend/blueprint/inspector.js)

Инспектор показывает сведения об узле, репликах, источниках и ЗУН. Неверная цитата не привязывается к записи.

**Регрессионная проверка** — При проверке нового источника сверить фрагмент с исходной версией.

### 04. Подключить запуск и загрузку реальной карты

**Готово** · Этап 2.12 · [Задача №31](https://github.com/Kardailskii/modeusaristo-backlog/issues/31) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-04.md) · [Код](../../mvp1/frontend/check_blueprint.py)

Запуск из «Агентов» вызывает серверную сборку, сохраняет версию и открывает её по ID. Следующее интервью дополняет дерево.

**Регрессионная проверка** — Повторять тест добавления ответа в карту с ручными и автоматическими ЗУН.

### 05. Изолировать состояния исследований

**Частично** · Этап 2.13 · [Задача №32](https://github.com/Kardailskii/modeusaristo-backlog/issues/32) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-05.md) · [Код](../../mvp1/frontend/blueprint/research.js)

Ключи версии и черновика разделены по исследованию и снимку, есть защита от устаревшего ответа загрузки.

**Следующее действие** — В основной ветке автоматизировать два исследования с одинаковым ID действия, разными черновиками и задержанным ответом.

### 06. Реализовать перетаскивание задачи между функциями

**Готово** · Этап 2.14 · [Задача №33](https://github.com/Kardailskii/modeusaristo-backlog/issues/33) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-06.md) · [Код](../../mvp1/frontend/blueprint/map.js)

Перенос меняет родителя задачи, есть предварительная связь, проверка цели и отмена. Действия остаются при своих ID.

**Регрессионная проверка** — Закрепить перенос с проверкой цитаты и ЗУН после повторного открытия в задаче №43.

### 07. Реализовать API сохранения правок

**Частично** · Этап 2.15 · [Задача №34](https://github.com/Kardailskii/modeusaristo-backlog/issues/34) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-07.md) · [Код](../../mvp1/database/db_manager.py)

Сервер принимает целую карту и проверяет ожидаемую версию. Тест устаревшей записи проходит.

**Следующее действие** — Проверить отдельную команду переноса с позицией и отказ при неверном родителе. Сейчас запись выполняется для всей карты.

### 08. Добавить редактирование элементов

**Частично** · Этап 2.16 · [Задача №36](https://github.com/Kardailskii/modeusaristo-backlog/issues/36) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-09.md) · [Код](../../mvp1/frontend/blueprint/inspector.js)

Реализованы добавление, правка и удаление узлов, редактирование ЗУН и их связей.

**Следующее действие** — Проверить на общем ЗУН, что меняются только затронутые связи. Закрепить отмену правки и повторную проверку прежней цитаты.

### 09. Добавить проверку методологом

**Частично** · Этап 2.17 · [Задача №37](https://github.com/Kardailskii/modeusaristo-backlog/issues/37) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-10.md) · [Код](../../mvp1/frontend/blueprint/inspector.js)

У узла и связи ЗУН раздельные решения, автор, комментарий, время и версия. Оценка Expert хранится отдельно.

**Следующее действие** — Проверить два последовательных решения с историей, запрет неизвестного статуса и конфликт устаревшей версии.

### 10. Расширить операции с деревом

**Частично** · Этап 3.07 · [Задача №35](https://github.com/Kardailskii/modeusaristo-backlog/issues/35) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-08.md) · [Код](../../mvp1/frontend/blueprint/map.js)

Есть перенос действия между задачами и поддержка позиции в функции изменения родителя.

**Следующее действие** — Дать пользователю явную перестановку соседей в одном родителе и проверить порядок после перезагрузки.

### 11. Добавить очередь спорных элементов

**Частично** · Этап 3.08 · [Задача №38](https://github.com/Kardailskii/modeusaristo-backlog/issues/38) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-11.md) · [Код](../../mvp1/frontend/blueprint/inspector.js)

Панель качества фильтрует недостающие доказательства, устаревшие цитаты и незакрытые решения. Есть переход к связи ЗУН.

**Следующее действие** — Добавить отдельный фильтр частичного подтверждения Expert и проверить обновление очереди после решения.

### 12. Показать версии, список исследований и экспорт

**Готово** · Этап 3.09 · [Задача №39](https://github.com/Kardailskii/modeusaristo-backlog/issues/39) · [Критерии](../plans/team-development/tasks/blueprint/BLUEPRINT-12.md) · [Код](../../mvp1/frontend/blueprint/research.js)

Есть список исследований, история, сравнение версий по ID и выгрузка выбранной версии в JSON или Markdown.

**Регрессионная проверка** — Сравнивать экспорт выбранной старой версии с её содержимым на сервере.
