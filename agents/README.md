# agents — поставка MVP1 (AGENTS-07/03/04/05/08/09)

Папка с работой разработчика агентов. Коммит: `mvp1`.

## Состав
- `mvp1.patch` — единый diff (base: feature/streamlit-interface). Накладывается: `git apply mvp1.patch`
- `source/` — все 19 изменённых файлов (пути относительно корня репозитория)
- `reports/` — RESEARCH_REPORT, MVP1_REPORT, TEAMLEAD_MESSAGE, CODE_REVIEW

## Как применить реальный код (опционально)
Находясь в корне code-репозитория на базе `feature/streamlit-interface`:
```
git apply agents/mvp1.patch
pip install fastapi pydantic httpx pytest requests
python -m pytest synthesizer/tests -q   # 42 passed
```
