"""Web server: a small JSON API plus the dashboard page.

Run with:  python main.py serve   then open http://127.0.0.1:8000
"""
from pathlib import Path
from typing import List, Optional

import requests
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import ai_coach
import db
import service

app = FastAPI(title="NextLeet")
STATIC = Path(__file__).parent / "static"
# The React frontend (cd frontend && npm run build). Falls back to the old page if not built.
DIST = Path(__file__).parent / "frontend" / "dist"
if (DIST / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


def _run(fn, *args, **kwargs):
    """Turn our own errors into clean HTTP errors the page can show."""
    try:
        return fn(*args, **kwargs)
    except db.NoUserError as exc:
        raise HTTPException(409, str(exc))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except ai_coach.CoachUnavailable as exc:
        raise HTTPException(503, str(exc))
    except requests.RequestException:
        raise HTTPException(502, "Couldn't reach LeetCode. Check your internet connection and try again.")
    except RuntimeError as exc:   # LeetCode answered with an error
        raise HTTPException(502, str(exc))


class InitBody(BaseModel):
    username: str = ""
    cookie: str = ""


class HintBody(BaseModel):
    used: bool = True


class TopicsBody(BaseModel):
    known: List[str]


class LearnedBody(BaseModel):
    text: Optional[str] = None
    ids: Optional[List[str]] = None


class LogBody(BaseModel):
    problem: str
    tries: Optional[int] = None
    hint: bool = False
    failed: bool = False


class MarkBody(BaseModel):
    problem: str
    action: str


class ResolveBody(BaseModel):
    problem: str
    outcome: str   # "solved" or "gave_up"


class SubtopicsBody(BaseModel):
    problem: str
    subtopics: List[str] = []   # empty = go back to the automatic mapping


class KeyBody(BaseModel):
    value: str = ""


@app.get("/")
def index():
    page = DIST / "index.html"
    return FileResponse(page if page.exists() else STATIC / "index.html")


@app.get("/api/status")
def status():
    return _run(service.status)


@app.post("/api/init")
def init(body: InitBody):
    if not (body.username.strip() or body.cookie.strip()):
        raise HTTPException(400, "Enter your LeetCode username or paste your cookie.")
    return {"message": _run(service.init_user, body.username, body.cookie)}


@app.post("/api/sync")
def sync(refresh: bool = False):
    # Plain `def` endpoints run in a worker thread, so a slow sync doesn't freeze the server.
    _run(service.sync, refresh)
    return {"ok": True}


@app.get("/api/topics")
def topics():
    return _run(service.topics)


@app.post("/api/topics")
def set_topics(body: TopicsBody):
    return _run(service.set_known, body.known)


@app.post("/api/learned")
def learned(body: LearnedBody):
    if not (body.ids or (body.text or "").strip()):
        raise HTTPException(400, "Type what you learned.")
    return _run(service.mark_learned, body.text, body.ids)


@app.get("/api/learn-next")
def learn_next():
    return _run(service.learn_next)


@app.get("/api/stats")
def stats():
    return _run(service.stats)


@app.get("/api/attempts")
def attempts():
    return _run(service.attempts)


@app.get("/api/recommend")
def recommend(subtopic: Optional[str] = None, n: int = 8):
    overall, picks = _run(service.recommend, subtopic or None, n)
    return {"overall": overall, "picks": picks}


@app.get("/api/ask")
def ask(q: str = "", n: int = 8):
    return _run(service.ask, q, n)


@app.post("/api/attempts/{attempt_id}/hint")
def hint(attempt_id: int, body: HintBody):
    return _run(service.set_hint, attempt_id, body.used)


@app.post("/api/log")
def log(body: LogBody):
    if not body.problem.strip():
        raise HTTPException(400, "Enter a problem number or title.")
    return _run(service.log_attempt, body.problem, body.tries, body.hint, body.failed)


@app.post("/api/mark")
def mark(body: MarkBody):
    return _run(service.mark_problem, body.problem, body.action)


@app.post("/api/resolve")
def resolve(body: ResolveBody):
    return _run(service.resolve_problem, body.problem, body.outcome)


@app.post("/api/problem/subtopics")
def problem_subtopics(body: SubtopicsBody):
    return _run(service.set_problem_subtopics, body.problem, body.subtopics)


@app.get("/api/coach")
def coach(q: str = "", n: int = 6):
    return _run(service.coach_explain, q, n)


@app.delete("/api/user")
def delete_user():
    return _run(service.delete_user_data)


@app.post("/api/settings/openrouter")
def set_openrouter(body: KeyBody):
    return _run(service.set_openrouter_key, body.value)


@app.post("/api/settings/leetcode")
def set_leetcode(body: KeyBody):
    return _run(service.set_leetcode_cookie, body.value)
