"""Shared actions used by both the command line (main.py) and the web server (server.py)."""
import json
import re
import time
from datetime import date

import ai_coach
import catalog
import collector
import db
import leetcode_api as api
import recommender
import skill_model


# ---------- setup and sync ----------

def status():
    with db.connect() as conn:
        user = conn.execute("SELECT * FROM users ORDER BY id LIMIT 1").fetchone()
        has_problems = bool(conn.execute("SELECT 1 FROM problems LIMIT 1").fetchone())
        if user is None:
            return {"username": None, "onboarded": False, "synced": False, "ai": bool(ai_coach.resolve_key(None)),
                    "cookie": False}
        last = db.get_setting(conn, user["id"], "last_synced")
        return {"username": user["leetcode_username"], "onboarded": bool(user["onboarded"]),
                "synced": has_problems and user["tag_counts"] is not None,
                "ai": bool(ai_coach.resolve_key(db.get_setting(conn, user["id"], "openrouter_key"))),
                "cookie": bool(db.get_setting(conn, user["id"], "leetcode_session")),
                "cookie_expired": bool(db.get_setting(conn, user["id"], "cookie_expired")),
                "last_synced": int(last) if last else None}


def init_user(username=None, cookie=None):
    """Sign up with a username, a LeetCode cookie, or both. With a cookie the
    username is read from it, and your full solved list is imported on sync."""
    username, cookie = (username or "").strip(), (cookie or "").strip()
    if cookie:
        owner = api.check_session_cookie(cookie)
        if not owner:
            raise ValueError("LeetCode didn't accept that cookie. Copy it again while logged in to leetcode.com.")
        if username and owner.lower() != username.lower():
            raise ValueError(f"That cookie belongs to '{owner}', not '{username}'.")
        username = owner
    if not username:
        raise ValueError("Enter your LeetCode username or paste your cookie.")
    api.fetch_user_profile(username)   # fails early with a clear message if the user doesn't exist
    message = _create_user(username)
    if cookie:
        with db.connect() as conn:
            db.set_setting(conn, 1, "leetcode_session", cookie)
            db.set_setting(conn, 1, "cookie_expired", None)
    return message


USER_TABLES = ("subtopic_ratings", "attempts", "known_subtopics", "hidden_problems", "rating_history",
               "settings", "history_fetched")


def delete_user_data():
    """Delete the account and everything stored for it: ratings, attempts, known
    topics, hidden problems, history, saved keys/cookie. The shared problem
    catalogue stays, so a new sign-up doesn't have to download it again."""
    with db.connect() as conn:
        user = db.get_user(conn)
        for table in USER_TABLES:
            conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (user["id"],))
        conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))
    return {"deleted": True, "message": "All your NextLeet data was deleted."}


def _create_user(username):
    with db.connect() as conn:
        existing = conn.execute("SELECT * FROM users WHERE id = 1").fetchone()
        if existing:
            conn.execute("UPDATE users SET leetcode_username = ?, tag_counts = NULL, onboarded = 0 WHERE id = 1",
                         (username,))
            for table in USER_TABLES:
                conn.execute(f"DELETE FROM {table} WHERE user_id = 1")
            return f"Switched to '{username}'."
        conn.execute("INSERT INTO users (id, leetcode_username) VALUES (1, ?)", (username,))
        return f"Created profile for '{username}'."


def sync(refresh=False, full=False):
    """refresh: re-download every problem too. full: re-download your full solved
    and attempted lists now (otherwise at most every few hours)."""
    with db.connect() as conn:
        user = db.get_user(conn)
        collector.sync_problems(conn, force=refresh)
        collector.sync_user(conn, user, full=full or refresh)
        _snapshot(conn, user["id"])


def _snapshot(conn, user_id):
    known = _known(conn, user_id)
    rows = [r for r in conn.execute("SELECT * FROM subtopic_ratings WHERE user_id = ?", (user_id,)) if r["subtopic_id"] in known]
    if rows:
        conn.execute("INSERT OR REPLACE INTO rating_history (user_id, day, overall) VALUES (?, ?, ?)",
                     (user_id, date.today().isoformat(), skill_model.overall_rating(rows)))


def _known(conn, user_id):
    return {r[0] for r in conn.execute("SELECT subtopic_id FROM known_subtopics WHERE user_id = ?", (user_id,))} \
        | catalog.taxonomy().always_known


# ---------- subtopics you know ----------

def topics():
    """The full catalog, grouped by category, with what you know marked."""
    tax = catalog.taxonomy()
    with db.connect() as conn:
        user = db.get_user(conn)
        known = _known(conn, user["id"])
        catalog.ensure_mapping(conn)
        counts = {r[0]: r[1] for r in conn.execute("""
            SELECT ps.subtopic_id, COUNT(*) FROM problem_subtopics ps JOIN problems p ON p.slug = ps.problem_slug
            WHERE ps.matched = 1 AND p.excluded = 0 GROUP BY ps.subtopic_id""")}
    groups = []
    for cat in tax.categories:
        subs = [{"id": s["id"], "name": s["name"], "known": s["id"] in known,
                 "always": s["id"] in tax.always_known, "prereqs": s.get("prereqs", []),
                 "problems": counts.get(s["id"], 0)}
                for s in tax.subtopics if s["category"] == cat]
        groups.append({"category": cat, "subtopics": subs})
    return groups


def _with_prereqs(ids):
    """ids plus all their prerequisites, all the way down."""
    tax = catalog.taxonomy()
    wanted = {i for i in ids if i in tax.by_id}
    stack = list(wanted)
    while stack:
        for p in tax.by_id[stack.pop()].get("prereqs", []):
            if p not in wanted:
                wanted.add(p)
                stack.append(p)
    return wanted


def set_known(ids):
    """Replace the set of subtopics you know (sign-up and Settings). Prerequisites
    of anything you pick are added too, since you can't know one without the other."""
    tax = catalog.taxonomy()
    wanted = _with_prereqs(ids)
    with db.connect() as conn:
        user = db.get_user(conn)
        current = {r[0]: r[1] for r in conn.execute(
            "SELECT subtopic_id, learned_at FROM known_subtopics WHERE user_id = ?", (user["id"],))}
        conn.execute("DELETE FROM known_subtopics WHERE user_id = ?", (user["id"],))
        conn.executemany("INSERT INTO known_subtopics (user_id, subtopic_id, learned_at) VALUES (?, ?, ?)",
                         [(user["id"], s, current.get(s, 0)) for s in wanted])
        conn.execute("UPDATE users SET onboarded = 1 WHERE id = ?", (user["id"],))
        catalog.ensure_mapping(conn)
        skill_model.recompute(conn, user)
        _snapshot(conn, user["id"])
        added = sorted(wanted - set(ids))
        return {"known": len(wanted | tax.always_known),
                "added_prereqs": [tax.by_id[a]["name"] for a in added]}


def mark_learned(text=None, ids=None):
    """'I just learned X': adds subtopics with a 2-week boost. Matches free text
    with the AI coach when a key is set, otherwise by name/alias matching."""
    tax = catalog.taxonomy()
    via, note = "id", None
    with db.connect() as conn:
        user = db.get_user(conn)
        if not ids:
            key = ai_coach.resolve_key(db.get_setting(conn, user["id"], "openrouter_key"))
            via = "ai"
            try:
                ids = ai_coach.map_subtopics(key, text, {s["id"]: s["name"] for s in tax.subtopics})
            except ai_coach.CoachUnavailable as exc:
                via, note = "text", str(exc) if key else None
                ids = tax.search(text)
        ids = [i for i in ids if i in tax.by_id]
        if not ids:
            raise ValueError(f"Couldn't match '{text}' to a subtopic. Try a name like 'Dijkstra' or 'Sliding window'.")
        now = int(time.time())
        known = _known(conn, user["id"])
        missing = sorted((_with_prereqs(ids) - set(ids)) - known, key=lambda s: tax.order[s])
        for i in ids:
            conn.execute("INSERT OR REPLACE INTO known_subtopics (user_id, subtopic_id, learned_at) VALUES (?, ?, ?)",
                         (user["id"], i, now))
        for p in missing:   # prerequisites are implied, without the boost
            conn.execute("INSERT OR IGNORE INTO known_subtopics (user_id, subtopic_id, learned_at) VALUES (?, ?, 0)",
                         (user["id"], p))
        skill_model.recompute(conn, user)
        return {"subtopics": [tax.by_id[i]["name"] for i in ids], "via": via, "note": note,
                "added_prereqs": [tax.by_id[p]["name"] for p in missing]}


def learn_next(limit=5):
    with db.connect() as conn:
        user = db.get_user(conn)
        catalog.ensure_mapping(conn)
        return recommender.learn_next(conn, user["id"], limit)


# ---------- reading state ----------

def stats():
    tax = catalog.taxonomy()
    with db.connect() as conn:
        user = db.get_user(conn)
        known = _known(conn, user["id"])
        now = time.time()
        rows = [r for r in conn.execute("SELECT * FROM subtopic_ratings WHERE user_id = ?", (user["id"],))
                if r["subtopic_id"] in known and r["subtopic_id"] in tax.by_id]
        subs = []
        for r in rows:
            eff = skill_model.effective_rating(r["rating"], r["last_practiced"], now)
            s = tax.by_id[r["subtopic_id"]]
            subs.append({"id": s["id"], "name": s["name"], "category": s["category"], "rating": round(eff),
                         "rust": round(r["rating"] - eff), "solved": r["solved_count"],
                         "last_practiced": r["last_practiced"],
                         "breakdown": json.loads(r["breakdown"] or "{}")})
        subs.sort(key=lambda t: t["rating"], reverse=True)
        history = [dict(h) for h in conn.execute(
            "SELECT day, overall FROM rating_history WHERE user_id = ? ORDER BY day", (user["id"],))]
        learned = [{"id": r[0], "name": tax.by_id[r[0]]["name"]} for r in conn.execute(
            "SELECT subtopic_id FROM known_subtopics WHERE user_id = ? AND learned_at > ? ORDER BY learned_at DESC",
            (user["id"], now - recommender.LEARNED_WINDOW_DAYS * 86400)) if r[0] in tax.by_id]
        recent = [dict(a) for a in conn.execute("""
            SELECT a.id, a.problem_slug AS slug, COALESCE(p.title, a.problem_slug) AS title, a.solved,
                   a.tries, a.used_hint, a.source, a.attempted_at
            FROM attempts a LEFT JOIN problems p ON p.slug = a.problem_slug
            WHERE a.user_id = ? AND a.attempted_at > 0 AND a.source != 'marked'
            ORDER BY a.attempted_at DESC LIMIT 15
        """, (user["id"],))]
        solved_total = conn.execute("SELECT COUNT(DISTINCT problem_slug) FROM attempts WHERE user_id = ? AND solved = 1",
                                    (user["id"],)).fetchone()[0]
        return {"username": user["leetcode_username"], "overall": round(skill_model.overall_rating(rows, now)),
                "subtopics": subs, "known_count": len(known), "history": history, "learned": learned,
                "recent": recent, "tracked_solved": solved_total}


def attempts():
    """Every problem you have attempted (latest attempt per problem), with its
    difficulty, rating, interview badges and the subtopics it trains."""
    tax = catalog.taxonomy()
    with db.connect() as conn:
        user = db.get_user(conn)
        catalog.ensure_mapping(conn)
        rows = conn.execute("""
            SELECT a.id, a.problem_slug AS slug, COALESCE(p.title, a.problem_slug) AS title,
                   p.frontend_id, p.difficulty, p.rating, p.badges, a.solved, a.tries, a.used_hint,
                   a.source, a.attempted_at
            FROM attempts a LEFT JOIN problems p ON p.slug = a.problem_slug
            WHERE a.user_id = ?
            ORDER BY a.attempted_at DESC, a.id DESC
        """, (user["id"],)).fetchall()
        subs = {}
        for slug, sid in conn.execute("""
            SELECT ps.problem_slug, ps.subtopic_id FROM problem_subtopics ps
            JOIN attempts a ON a.problem_slug = ps.problem_slug AND a.user_id = ?
            WHERE ps.matched = 1""", (user["id"],)):
            if sid in tax.by_id and tax.by_id[sid]["name"] not in subs.setdefault(slug, []):
                subs[slug].append(tax.by_id[sid]["name"])
    out, seen = [], set()
    for r in rows:
        if r["slug"] in seen:
            continue
        seen.add(r["slug"])
        out.append({"id": r["id"], "slug": r["slug"], "title": r["title"], "number": r["frontend_id"],
                    "difficulty": r["difficulty"], "rating": round(r["rating"]) if r["rating"] else None,
                    "badges": json.loads(r["badges"] or "[]"), "solved": bool(r["solved"]),
                    "tries": r["tries"], "used_hint": bool(r["used_hint"]), "source": r["source"],
                    "attempted_at": r["attempted_at"], "subtopics": subs.get(r["slug"], []),
                    "url": f"https://leetcode.com/problems/{r['slug']}/"})
    return out


def resolve_subtopic(text):
    tax = catalog.taxonomy()
    if text in tax.by_id:
        return text
    found = tax.search(text)
    if not found:
        raise ValueError(f"Unknown subtopic '{text}'. Try a name like 'Dijkstra' or 'Sliding window'.")
    return found[0]


def recommend(subtopic_text=None, limit=8):
    with db.connect() as conn:
        user = db.get_user(conn)
        catalog.ensure_mapping(conn)
        sid = resolve_subtopic(subtopic_text) if subtopic_text else None
        if sid and sid not in _known(conn, user["id"]):
            raise ValueError(f"You haven't marked '{catalog.taxonomy().by_id[sid]['name']}' as learned yet.")
        picks, overall = recommender.recommend(conn, user["id"], limit=limit, subtopics={sid} if sid else None)
        return overall, _format(picks)


def _format(picks):
    return [{
        "slug": s["problem"]["slug"], "id": s["problem"]["frontend_id"], "title": s["problem"]["title"],
        "difficulty": s["problem"]["difficulty"], "rating": round(s["problem"]["rating"]),
        "kind": s["kind"], "reason": s["reason"], "subtopic": s["subtopic_name"],
        "subtopics": s["subtopics"], "badges": s["badges"],
        "url": f"https://leetcode.com/problems/{s['problem']['slug']}/",
    } for s in picks]


INTERVIEW_WORDS = re.compile(r"interview|placement|faang|maang|neetcode|blind|top interview|oa\b|online assessment", re.I)


def _parse_plain(text):
    """No-AI understanding of a request: difficulty words, a number, 'interview', topic names."""
    low = text.lower()
    diffs = [d for d in ("Easy", "Medium", "Hard") if re.search(rf"\b{d.lower()}s?\b", low)]
    num = re.search(r"\b([1-9]|1[0-9]|20)\b", low)
    return {"subtopics": catalog.taxonomy().find_all(text), "difficulties": diffs,
            "interview_only": bool(INTERVIEW_WORDS.search(low)), "count": int(num.group(1)) if num else 0}


def ask(text, limit=8):
    """A request in plain words: '3 medium DP problems for interviews',
    'something easy on graphs', 'hard binary search'. Understood by the AI coach
    when a key is set, otherwise by simple word matching."""
    text = (text or "").strip()
    tax = catalog.taxonomy()
    with db.connect() as conn:
        user = db.get_user(conn)
        catalog.ensure_mapping(conn)
        key = ai_coach.resolve_key(db.get_setting(conn, user["id"], "openrouter_key"))
        via, note = "plain", None
        parsed = None
        if key and text:
            try:
                parsed, via = ai_coach.parse_query(key, text, {s["id"]: s["name"] for s in tax.subtopics}), "ai"
            except ai_coach.CoachUnavailable as exc:
                note = str(exc)
        if parsed is None:
            parsed = _parse_plain(text)
        known = _known(conn, user["id"])
        unknown = [s for s in parsed["subtopics"] if s not in known]
        extra = _with_prereqs(unknown) if unknown else set()
        count = parsed["count"] or limit
        picks, overall = recommender.recommend(conn, user["id"], limit=count, subtopics=parsed["subtopics"],
                                               difficulties=parsed["difficulties"],
                                               interview_only=parsed["interview_only"], extra_known=extra)
        understood = {"subtopics": [tax.by_id[s]["name"] for s in parsed["subtopics"]],
                      "difficulties": parsed["difficulties"], "interview_only": parsed["interview_only"],
                      "count": count, "not_learned": [tax.by_id[s]["name"] for s in unknown]}
        return {"overall": overall, "picks": _format(picks), "understood": understood, "via": via, "note": note}


# ---------- logging attempts ----------

def _find_problem(conn, ref):
    ref = ref.strip()
    p = conn.execute("SELECT slug, title FROM problems WHERE slug = ? OR frontend_id = ? OR lower(title) = lower(?)",
                     (ref, ref, ref)).fetchone()
    if p is None:
        raise ValueError(f"Problem '{ref}' not found. Use its number, slug or exact title.")
    return p


def log_attempt(problem, tries=None, hint=False, failed=False):
    with db.connect() as conn:
        user = db.get_user(conn)
        p = _find_problem(conn, problem)
        conn.execute("""INSERT INTO attempts (user_id, problem_slug, solved, tries, used_hint, source, attempted_at, applied)
                        VALUES (?, ?, ?, ?, ?, 'manual', ?, 1)""",
                     (user["id"], p["slug"], int(not failed), tries, int(hint), int(time.time())))
        return {"title": p["title"], "changes": _recompute_and_diff(conn, user, p["slug"])}


def _recompute_and_diff(conn, user, slug):
    """Recompute ratings and report how the problem's subtopics moved."""
    before = {r["subtopic_id"]: r["rating"] for r in conn.execute(
        "SELECT subtopic_id, rating FROM subtopic_ratings WHERE user_id = ?", (user["id"],))}
    skill_model.recompute(conn, user)
    tax = catalog.taxonomy()
    changes = []
    for sid in skill_model.trained_subtopics(conn, slug):
        r = conn.execute("SELECT rating FROM subtopic_ratings WHERE user_id = ? AND subtopic_id = ?",
                         (user["id"], sid)).fetchone()
        if r and sid in before:
            changes.append({"topic": tax.by_id[sid]["name"] if sid in tax.by_id else sid,
                            "before": round(before[sid]), "after": round(r["rating"])})
    _snapshot(conn, user["id"])
    return changes


def set_hint_for_problem(problem, used=True):
    """Hint flag on your most recent solve of a problem (for the command line)."""
    with db.connect() as conn:
        user = db.get_user(conn)
        p = _find_problem(conn, problem)
        a = conn.execute("SELECT id FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 1 "
                         "ORDER BY attempted_at DESC LIMIT 1", (user["id"], p["slug"])).fetchone()
        if a is None:
            raise ValueError(f"No solve of '{p['title']}' recorded yet. Sync first, or use: log {problem} --hint")
    return set_hint(a["id"], used)


def set_hint(attempt_id, used=True):
    """'I used a hint on this one': LeetCode doesn't record hints, so you tell the
    app, and the problem's subtopic ratings are recomputed."""
    with db.connect() as conn:
        user = db.get_user(conn)
        a = conn.execute("SELECT a.problem_slug, COALESCE(p.title, a.problem_slug) AS title FROM attempts a "
                         "LEFT JOIN problems p ON p.slug = a.problem_slug WHERE a.id = ? AND a.user_id = ?",
                         (attempt_id, user["id"])).fetchone()
        if a is None:
            raise ValueError("That attempt doesn't exist.")
        conn.execute("UPDATE attempts SET used_hint = ? WHERE id = ?", (int(used), attempt_id))
        return {"title": a["title"], "used_hint": used, "changes": _recompute_and_diff(conn, user, a["problem_slug"])}


def mark_problem(problem, action):
    """'solved': you've done it before (no rating change, never recommended again
    except as a rare revision pick). 'hide': never show it again."""
    with db.connect() as conn:
        user = db.get_user(conn)
        p = _find_problem(conn, problem)
        if action == "solved":
            # Dated today, so it can't come back as a "revisit" for at least 60 days.
            conn.execute("""INSERT INTO attempts (user_id, problem_slug, solved, source, attempted_at, applied)
                            SELECT ?, ?, 1, 'marked', ?, 1
                            WHERE NOT EXISTS (SELECT 1 FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 1)""",
                         (user["id"], p["slug"], int(time.time()), user["id"], p["slug"]))
            skill_model.recompute(conn, user)
        elif action == "hide":
            conn.execute("INSERT OR REPLACE INTO hidden_problems (user_id, problem_slug, hidden_at) VALUES (?, ?, ?)",
                         (user["id"], p["slug"], int(time.time())))
        else:
            raise ValueError("Action must be 'solved' or 'hide'.")
        return {"title": p["title"], "action": action}


def resolve_problem(problem, outcome):
    """A recommendation was solved or given up on (from the question list).

    Reads your last ~20 LeetCode submissions (a quick sync) so a real attempt is
    recorded with its exact tries and time. If LeetCode has nothing for it (you
    didn't submit there), it's recorded by hand instead: 'solved' as already
    solved, 'gave_up' as a give-up (skipped for 14 days, then offered as a retry).
    Returns the rating changes for the problem's subtopics."""
    if outcome not in ("solved", "gave_up"):
        raise ValueError("Outcome must be 'solved' or 'gave_up'.")
    with db.connect() as conn:
        user = db.get_user(conn)
        p = _find_problem(conn, problem)
        uid, slug = user["id"], p["slug"]
        before = {r["subtopic_id"]: r["rating"] for r in conn.execute(
            "SELECT subtopic_id, rating FROM subtopic_ratings WHERE user_id = ?", (uid,))}

        collector.sync_user(conn, user)   # quick: recent submissions, no full lists
        now = int(time.time())
        if outcome == "solved":
            row = conn.execute("""SELECT tries FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 1
                                  AND source = 'leetcode' ORDER BY attempted_at DESC LIMIT 1""", (uid, slug)).fetchone()
            found = row is not None
            tries = row["tries"] if row else None
            if not found:
                conn.execute("""INSERT INTO attempts (user_id, problem_slug, solved, source, attempted_at, applied)
                                SELECT ?, ?, 1, 'marked', ?, 1
                                WHERE NOT EXISTS (SELECT 1 FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 1)""",
                             (uid, slug, now, uid, slug))
        else:
            row = conn.execute("""SELECT tries FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 0
                                  AND source = 'leetcode-tried' AND attempted_at > ?""", (uid, slug, now - 7 * 86400)).fetchone()
            found = row is not None
            tries = row["tries"] if row else None
            if not found:
                conn.execute("""INSERT INTO attempts (user_id, problem_slug, solved, tries, used_hint, source, attempted_at, applied)
                                VALUES (?, ?, 0, NULL, 0, 'manual', ?, 1)""", (uid, slug, now))
        changes = _diff_since(conn, user, slug, before)
        return {"title": p["title"], "outcome": outcome, "found_on_leetcode": found, "tries": tries,
                "changes": changes}


def _diff_since(conn, user, slug, before):
    """Recompute ratings and report how the problem's subtopics moved since `before`."""
    skill_model.recompute(conn, user)
    tax = catalog.taxonomy()
    changes = []
    for sid in skill_model.trained_subtopics(conn, slug):
        r = conn.execute("SELECT rating FROM subtopic_ratings WHERE user_id = ? AND subtopic_id = ?",
                         (user["id"], sid)).fetchone()
        if r and sid in before:
            changes.append({"topic": tax.by_id[sid]["name"] if sid in tax.by_id else sid,
                            "before": round(before[sid]), "after": round(r["rating"])})
    _snapshot(conn, user["id"])
    return changes


# ---------- settings ----------

def set_openrouter_key(key):
    key = (key or "").strip()
    with db.connect() as conn:
        user = db.get_user(conn)
        if not key:
            db.set_setting(conn, user["id"], "openrouter_key", None)
            return {"saved": False, "message": "OpenRouter key removed."}
        if not ai_coach.check_key(key):
            raise ValueError("OpenRouter rejected that key. Copy it again from openrouter.ai/keys.")
        db.set_setting(conn, user["id"], "openrouter_key", key)
        return {"saved": True, "message": f"Key saved (ending …{key[-4:]})."}


def set_leetcode_cookie(cookie):
    cookie = (cookie or "").strip()
    with db.connect() as conn:
        user = db.get_user(conn)
        if not cookie:
            db.set_setting(conn, user["id"], "leetcode_session", None)
            db.set_setting(conn, user["id"], "cookie_expired", None)
            return {"saved": False, "message": "LeetCode cookie removed."}
        owner = api.check_session_cookie(cookie)
        if not owner:
            raise ValueError("LeetCode didn't accept that cookie. It may have expired; copy it again.")
        if owner.lower() != user["leetcode_username"].lower():
            raise ValueError(f"That cookie belongs to '{owner}', not '{user['leetcode_username']}'.")
        db.set_setting(conn, user["id"], "leetcode_session", cookie)
        db.set_setting(conn, user["id"], "cookie_expired", None)
    sync(full=True)   # import your full solved list right away
    return {"saved": True, "message": "Cookie saved; your full solved list was imported."}


# ---------- AI coach ----------

def coach_explain(text=None, limit=6):
    """Your request's picks, ordered and explained by the AI coach (plain if AI is off)."""
    r = ask(text, limit)
    picks, overall = r["picks"], r["overall"]
    if not picks:
        return {"ai": False, "overview": "No matching problems.", "items": [], "understood": r["understood"], "via": r["via"]}
    s = stats()
    weakest = sorted(s["subtopics"], key=lambda t: t["rating"])[:12]
    brief_topics = [{"subtopic": t["name"], "rating": t["rating"], "solved": t["solved"]} for t in weakest]
    brief = [{"slug": p["slug"], "id": p["id"], "title": p["title"], "difficulty": p["difficulty"],
              "rating": p["rating"], "subtopic": p["subtopic"], "reason": p["reason"]} for p in picks]
    with db.connect() as conn:
        key = ai_coach.resolve_key(db.get_setting(conn, db.get_user(conn)["id"], "openrouter_key"))
    plain = [{**p, "why": p["reason"], "focus": ""} for p in picks]
    base = {"understood": r["understood"], "via": r["via"]}
    try:
        result = ai_coach.explain_picks(key, overall, brief_topics, brief)
    except ai_coach.CoachUnavailable as exc:
        return {**base, "ai": False, "note": str(exc), "overview": "", "items": plain}
    by_slug = {p["slug"]: p for p in picks}
    items, seen = [], set()
    for i in result["items"]:
        if i["slug"] in by_slug and i["slug"] not in seen:
            seen.add(i["slug"])
            items.append({**by_slug[i["slug"]], "why": i["why"] or by_slug[i["slug"]]["reason"], "focus": i["focus"]})
    items += [p for p in plain if p["slug"] not in seen]
    return {**base, "ai": True, "overview": result["overview"], "items": items}
