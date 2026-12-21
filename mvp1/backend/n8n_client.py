from backend.facts_builder import build_facts
import os
import requests


class N8NClient:
    """Stateless-клиент для взаимодействия с AI-агентами в n8n."""

    def __init__(self):
        # Адреса согласованы с воркфлоу из participant-3 (AGENTS-ARCHITECTURE-ANSWERS, §3).
        self.base_url = os.getenv("MODEUS_WEBHOOK_URL","http://localhost:5678/webhook").rstrip("/")

        self.persona_url = f"{self.base_url}/persona"
        self.interviewer_url = f"{self.base_url}/interviewer-next"
        self.expert_url = f"{self.base_url}/persona/respond"

        self.timeout = 120

    def _post(self, url, payload):
        """Отправляет POST-запрос и возвращает JSON-ответ.

        Допускает как согласованный формат {"ok": true, "data": {...}},
        так и «сырой» ответ воркфлоу (например, {"question": ...}),
        оборачивая его в успешный результат.
        """

        try:
            response = requests.post(
                url,
                json=payload,
                timeout=self.timeout
            )

            response.raise_for_status()
            result = response.json()

            # Явная ошибка по контракту.
            if isinstance(result, dict) and result.get("ok") is False:
                raise RuntimeError(
                    f"Ошибка n8n: {result.get('error')}"
                )

            return result

        except requests.exceptions.Timeout:
            raise RuntimeError(
                "Превышено время ожидания ответа от n8n."
            )

        except requests.exceptions.ConnectionError:
            raise RuntimeError(
                "Не удалось подключиться к n8n. "
                "Проверь, запущен ли n8n."
            )

        except requests.exceptions.HTTPError as error:
            raise RuntimeError(
                f"HTTP-ошибка: {error}"
            )

        except ValueError:
            raise RuntimeError(
                "n8n вернул некорректный JSON."
            )

    @staticmethod
    def _extract(result, key):
        """Извлекает поле из ответа, допуская согласованный и сырой форматы."""

        if not isinstance(result, dict):
            return result

        data = result.get("data", result)
        if isinstance(data, dict) and key in data:
            return data[key]

        # Сырой ответ воркфлоу: сам результат — нужные данные.
        if key in result:
            return result[key]

        return data

    def build_persona(self, facts):
        """Создаёт синтетическую персону.

        Возвращает согласованный ответ {"ok": true, "data": {"persona": ...}},
        либо сырой словарь от воркфлоу (нормализуется на стороне бэкенда).
        """

        return self._post(
            self.persona_url,
            facts
        )

    def get_question(self, message, history):
        """Получает следующий вопрос интервьюера.

        Допускает как согласованный {"ok": true, "data": {"question": ...}},
        так и сырой {"question": ...}.
        """

        return self._post(
            self.interviewer_url,
            {
                "message": message,
                "history": history
            }
        )

    def ask_expert(self, question, persona, facts, history):
        """Передаёт вопрос синтетическому эксперту."""

        return self._post(
            self.expert_url,
            {
                "question": question,
                "persona": persona,
                "facts": facts,
                "history": history
            }
        )

    def get_facts(
        self,
        profession,
        research_id=None,
        snapshot_id=None,
        test_mode=False,
    ):
        """Получает факты о выбранной профессии из SQLite (список).

        AGENTS-03: при необходимости факты можно привязать к
        исследованию/снимку. Возвращается плоский список фактов для
        совместимости с конвейером Persona Builder.
        """

        report = build_facts(
            profession,
            research_id=research_id,
            snapshot_id=snapshot_id,
            test_mode=test_mode,
        )

        return report.get("facts", [])
    