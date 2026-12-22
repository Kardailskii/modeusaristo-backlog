def quality_review(map_data: dict) -> dict:
    """Проверяет качество карты профессии.

    Дополнительно к базовым проверкам формирует отдельную секцию
    «спорных утверждений» (AGENTS-09) и помечает потерянные ссылки
    на источники (когда evidence указывает на отсутствующий ID).
    """
    nodes = map_data.get("nodes", [])
    available_source_ids = set(
        item for item in map_data.get("available_source_ids", [])
        if isinstance(item, str)
    )
    available_message_ids = set(
        item for item in map_data.get("available_message_ids", [])
        if isinstance(item, str)
    )

    issues = []
    checked_nodes = 0
    contested = []

    node_by_id = {
        node["id"]: node
        for node in nodes
        if isinstance(node, dict) and node.get("id")
    }

    for node in nodes:
        if not isinstance(node, dict):
            issues.append({
                "type": "invalid_node",
                "message": "Узел карты должен быть объектом.",
            })
            continue

        checked_nodes += 1
        node_id = node.get("id", "unknown")
        kind = node.get("kind")
        title = node.get("title", "")
        evidence = node.get("evidence", {})

        if not isinstance(title, str) or not title.strip():
            issues.append({
                "type": "empty_title",
                "node_id": node_id,
                "message": "У узла отсутствует название.",
            })

        if not isinstance(evidence, dict):
            evidence = {}

        if kind in {"task", "action"}:
            if node.get("operationality") != "operational":
                issues.append({
                    "type": "non_operational",
                    "node_id": node_id,
                    "message": "Задача или действие недостаточно операциональны.",
                })

        if node.get("operationality") == "uncertain":
            issues.append({
                "type": "uncertain_operationality",
                "node_id": node_id,
                "message": "Требуется уточнить операциональность узла.",
            })

        if (
            not evidence.get("evidence_message_ids")
            and not evidence.get("evidence_source_ids")
        ):
            issues.append({
                "type": "missing_evidence",
                "node_id": node_id,
                "message": "У узла отсутствуют подтверждающие доказательства.",
            })

        if node.get("review_status") != "approved":
            issues.append({
                "type": "not_approved",
                "node_id": node_id,
                "message": "Узел ещё не утверждён методологом.",
            })

        # Потерянные ссылки на источники/сообщения (AGENTS-09).
        for sid in evidence.get("evidence_source_ids", []):
            if sid not in available_source_ids:
                issues.append({
                    "type": "missing_source_link",
                    "node_id": node_id,
                    "message": f"Ссылка на источник {sid} не найдена в карте.",
                })
        for mid in evidence.get("evidence_message_ids", []):
            if mid not in available_message_ids:
                issues.append({
                    "type": "missing_message_link",
                    "node_id": node_id,
                    "message": f"Ссылка на сообщение {mid} не найдена в карте.",
                })

        parent_id = node.get("parent_id")
        if kind != "profession" and parent_id not in node_by_id:
            issues.append({
                "type": "missing_parent",
                "node_id": node_id,
                "message": "У узла отсутствует родитель.",
            })

        # Спорные утверждения: требуют проверки методолога/эксперта.
        needs_review = (
            node.get("review_status") in {"needs_review", "needs_evidence", "changes_requested"}
            or evidence.get("evidence_status") == "stale"
            or node.get("operationality") == "uncertain"
        )
        if kind in {"task", "action"} and needs_review:
            contested.append({
                "node_id": node_id,
                "title": title,
                "review_status": node.get("review_status"),
                "evidence_status": evidence.get("evidence_status"),
                "reason": (
                    "Требуется проверка методологом: "
                    "нет подтверждения или доказательство устарело."
                ),
            })

    return {
        "status": "passed" if not issues else "needs_review",
        "checked_nodes": checked_nodes,
        "issues_count": len(issues),
        "issues": issues,
        "contested": contested,
        "recommendation": (
            "Карта прошла проверку."
            if not issues
            else "Перед утверждением карты требуется проверка методологом."
        ),
    }
