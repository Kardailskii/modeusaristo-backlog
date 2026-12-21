"""Общий API с маршрутами корпуса до их подключения в backend.main."""
from backend.main import app

from .corpus_api import router

app.include_router(router)
