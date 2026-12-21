import hashlib
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4


SOURCE_TYPES = {
    "trudvsem": "vacancy",
    "habr_qna": "discussion",
}


def provenance(raw, normalized, source_type):
    source = str(raw.get("source") or "").strip()
    platform_id = str(raw.get("platform_id", raw.get("id") or raw.get("external_id")) or "").strip()
    external_id = platform_id or normalized["external_id"]
    is_mock = raw.get("is_mock")
    if is_mock is True:
        status = "mock"
    elif is_mock is False and SOURCE_TYPES.get(source) == source_type:
        status = "real"
    else:
        is_mock = None
        status = "unknown"
    return {
        **normalized,
        "external_id": external_id,
        "platform_id": platform_id or None,
        "source": source or "unknown",
        "source_type": source_type,
        "source_id": f"{source_type}:{source or 'unknown'}:{external_id}",
        "is_mock": is_mock,
        "provenance": status,
    }


def _json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)


def create_snapshot(connection, profession, records, *, raw_inputs=(), diagnostics=(), knowledge=None):
    snapshot_id = uuid4().hex
    sources = {}
    excluded = list(diagnostics)
    for record in records:
        if record["profession"] != profession:
            raise ValueError("Источник принадлежит другой профессии")
        status = record["provenance"]
        if status != "real" or record.get("is_mock") is not False:
            excluded.append(record)
            continue
        source_id = record["source_id"]
        versioned = {key: value for key, value in record.items() if key != "collected_at"}
        version = hashlib.sha256(_json(versioned).encode("utf-8")).hexdigest()
        sources.setdefault(source_id, {
            **record,
            "snapshot_id": snapshot_id,
            "source_version": version,
            "text": record.get("text") or record.get("responsibilities") or record.get("description")
            or record.get("title") or record["name"],
        })

    if knowledge is not None:
        knowledge = {**knowledge, "snapshot_id": snapshot_id}
        for field in ("responsibility_examples", "technical_question_examples"):
            knowledge[field] = [
                {
                    **example,
                    "snapshot_id": snapshot_id,
                    "source_version": sources[example["source_id"]]["source_version"],
                }
                for example in knowledge.get(field, [])
                if example.get("source_id") in sources
            ]
    snapshot = {
        "snapshot_id": snapshot_id,
        "profession": profession,
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "sources": [sources[key] for key in sorted(sources)],
        "diagnostics": excluded,
        "knowledge_base": knowledge,
    }
    connection.execute("""
        CREATE TABLE IF NOT EXISTS scout_snapshots (
            id TEXT PRIMARY KEY,
            profession TEXT NOT NULL,
            body TEXT NOT NULL,
            raw_inputs TEXT NOT NULL
        )
    """)
    connection.execute("""
        CREATE INDEX IF NOT EXISTS scout_snapshots_profession
        ON scout_snapshots (profession)
    """)
    connection.execute(
        "INSERT INTO scout_snapshots VALUES (?, ?, ?, ?)",
        (snapshot_id, profession, _json(snapshot), _json(list(raw_inputs))),
    )
    return snapshot


def save_payload_snapshots(connection, payload):
    audit = payload.get("scout_audit")
    if audit is None:
        return []
    records = payload["vacancies"] + payload["forum_discussions"]
    return [
        create_snapshot(
            connection,
            entry["profession"],
            [row for row in records if row["profession"] == entry["profession"]],
            raw_inputs=[
                raw for raw in audit["raw_inputs"]
                if isinstance(raw.get("record"), dict)
                and raw["record"].get("profession") == entry["profession"]
            ],
            diagnostics=[
                row for row in audit["diagnostics"]
                if row.get("profession") == entry["profession"]
            ],
            knowledge=entry,
        )
        for entry in payload["knowledge_bases"]
    ]


def save_rejected_inputs(connection, profession, audit):
    connection.execute("""
        CREATE TABLE IF NOT EXISTS scout_rejected_runs (
            id TEXT PRIMARY KEY,
            profession TEXT NOT NULL,
            captured_at TEXT NOT NULL,
            audit TEXT NOT NULL
        )
    """)
    connection.execute(
        "INSERT INTO scout_rejected_runs VALUES (?, ?, ?, ?)",
        (uuid4().hex, profession, datetime.now(timezone.utc).isoformat(), _json(audit)),
    )


def read_snapshot(db_path, profession, snapshot_id=None):
    uri = Path(db_path).resolve().as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as connection:
        if not connection.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='scout_snapshots'"
        ).fetchone():
            return None
        if snapshot_id is None:
            row = connection.execute(
                "SELECT body FROM scout_snapshots WHERE profession=? ORDER BY rowid DESC LIMIT 1",
                (profession,),
            ).fetchone()
        else:
            row = connection.execute(
                "SELECT body FROM scout_snapshots WHERE profession=? AND id=?",
                (profession, snapshot_id),
            ).fetchone()
        if not row:
            return None
        snapshot = json.loads(row[0])
        # Не выдаём старые смешанные снимки вместе с выводами, основанными на них.
        if any(record.get("source") == "hh.ru" for record in snapshot["sources"]):
            return None
        return snapshot


def read_source(snapshot, source_id, source_version=None):
    return next(
        (
            source for source in snapshot["sources"]
            if source["source_id"] == source_id
            and (source_version is None or source["source_version"] == source_version)
        ),
        None,
    )
