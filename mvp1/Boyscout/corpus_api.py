import sqlite3
from typing import Literal

from fastapi import APIRouter, FastAPI, HTTPException

from .corpus import read_snapshot, read_source
from .smartest_update import canonical_profession


router = APIRouter(prefix="/scout/corpus", tags=["Scout"])


def _load_snapshot(profession, snapshot_id):
    from database.db_manager import DB_PATH

    try:
        profession = canonical_profession(profession)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    try:
        snapshot = read_snapshot(DB_PATH, profession, snapshot_id)
    except (sqlite3.Error, ValueError) as exc:
        raise HTTPException(503, "Хранилище корпуса Scout недоступно") from exc
    if snapshot is None and snapshot_id is not None:
        raise HTTPException(404, "Снимок Scout не найден для этой профессии")
    return profession, snapshot


@router.get("")
def list_corpus(
    profession: str,
    snapshot_id: str | None = None,
    source_type: Literal["vacancy", "discussion"] | None = None,
):
    profession, snapshot = _load_snapshot(profession, snapshot_id)
    return {
        "profession": profession,
        "snapshot_id": snapshot["snapshot_id"] if snapshot else None,
        "captured_at": snapshot["captured_at"] if snapshot else None,
        "knowledge_base": snapshot.get("knowledge_base") if snapshot else None,
        "excluded_count": len(snapshot.get("diagnostics",[])) if snapshot else 0,
        "sources": [
            record for record in (snapshot["sources"] if snapshot else [])
            if source_type is None or record["source_type"] == source_type
        ],
    }


@router.get("/source")
def get_source(profession: str, snapshot_id: str, source_id: str, source_version: str | None = None):
    _, snapshot = _load_snapshot(profession, snapshot_id)
    source = read_source(snapshot, source_id, source_version)
    if source is None:
        raise HTTPException(404, "Источник не найден в снимке Scout")
    return {**source, "captured_at": snapshot["captured_at"]}


def create_app():
    app = FastAPI(title="Scout Corpus")
    app.include_router(router)
    return app
