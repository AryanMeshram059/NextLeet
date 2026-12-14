"""Collector: fetches data from LeetCode (and interview lists) into the database."""
import json
import time
from concurrent.futures import ThreadPoolExecutor

import catalog
import db
import leetcode_api as api
import skill_model


def sync_problems(conn, force=False):
    """Download every problem, difficulty ratings and interview lists. Runs once, or with --refresh."""
    count = conn.execute("SELECT COUNT(*) FROM problems").fetchone()[0]
    if count and not force:
        catalog.ensure_mapping(conn)
        return

    print("Downloading problems, contest ratings and interview lists...")
    with ThreadPoolExecutor(max_workers=4) as pool:   # side downloads run alongside the problem list
        ratings_job = pool.submit(api.fetch_contest_ratings)
        neetcode_job = pool.submit(api.fetch_neetcode_lists)
        plan_jobs = {p: pool.submit(api.fetch_study_plan, p) for p in catalog.STUDY_PLANS}
        problems = api.fetch_all_problems()
        contest = _result(ratings_job, "contest ratings", {})
        lists = _result(neetcode_job, "NeetCode list", [])
        for name, job in plan_jobs.items():
            lists += _result(job, f"study plan {name}", [])

    for p in problems:
        slug = p["titleSlug"]
        if slug in contest:
            rating, source = contest[slug], "contest"
        else:
            rating, source = skill_model.estimate_problem_rating(p["difficulty"], p["acRate"]), "estimated"
        conn.execute("""
            INSERT INTO problems (slug, frontend_id, title, difficulty, ac_rate, paid_only, likes, dislikes, rating, rating_source)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (slug) DO UPDATE SET
                title = excluded.title, difficulty = excluded.difficulty, ac_rate = excluded.ac_rate,
                paid_only = excluded.paid_only, likes = excluded.likes, dislikes = excluded.dislikes,
                rating = excluded.rating, rating_source = excluded.rating_source
        """, (slug, p["questionFrontendId"], p["title"], p["difficulty"], p["acRate"], int(p["isPaidOnly"]),
              p.get("likes") or 0, p.get("dislikes") or 0, rating, source))
        conn.execute("DELETE FROM problem_tags WHERE problem_slug = ?", (slug,))
        conn.executemany("INSERT INTO problem_tags (problem_slug, tag_slug, tag_name) VALUES (?, ?, ?)",
                         [(slug, t["slug"], t["name"]) for t in p["topicTags"]])
    if lists:
        conn.execute("DELETE FROM problem_lists")
        conn.executemany("INSERT OR IGNORE INTO problem_lists (problem_slug, list, grp) VALUES (?, ?, ?)", lists)
    catalog.rebuild_mapping(conn)
    print(f"Stored {len(problems)} problems, {len({r[0] for r in lists})} in interview lists.")


def _result(job, what, default):
    try:
        return job.result()
    except Exception as exc:   # the app still works without these, just less precisely
        print(f"  could not fetch {what} ({exc})")
        return default


def _read_window(submissions):
    """From your last ~20 submissions (public), per problem:
    tries[slug]  = wrong submissions before the accept + 1 (None if the accept sits
                   too close to the start of the window to be sure)
    failed[slug] = (failures, last time) for problems with failures but no accept:
                   attempted and not solved, which counts as a give-up."""
    subs = sorted((int(s["timestamp"]), s["titleSlug"], s["statusDisplay"]) for s in submissions)
    tries, wrong, last_fail, accepted = {}, {}, {}, set()
    for i, (ts, slug, status) in enumerate(subs):
        if status == "Accepted":
            if slug not in tries:
                n = wrong.get(slug, 0)
                tries[slug] = None if (n == 0 and i < 3) else n + 1
            accepted.add(slug)
            wrong[slug] = 0
        else:
            wrong[slug] = wrong.get(slug, 0) + 1
            last_fail[slug] = ts
    failed = {s: (wrong[s], last_fail[s]) for s in last_fail if s not in accepted}
    return tries, failed


def _summarize_history(history):
    """A problem's full submission history -> (solved, tries, time).
    Solved: tries until the first accept, and when that accept happened.
    Not solved: number of attempts, and when the last one happened."""
    for n, (ts, status) in enumerate(history, 1):
        if status == "Accepted":
            return True, n, ts
    if history:
        return False, len(history), history[-1][0]
    return None, None, None


HISTORY_BATCH = 150   # problem histories read per sync (each is one request)


def _fill_histories(conn, user, cookie):
    """With your cookie: read the submission history of problems we don't have
    exact tries for yet, newest first. Cached, so it's a one-time cost per problem."""
    uid = user["id"]
    todo = [r[0] for r in conn.execute("""
        SELECT a.problem_slug FROM attempts a
        WHERE a.user_id = ? AND a.source IN ('leetcode', 'leetcode-tried', 'leetcode-full')
          AND NOT EXISTS (SELECT 1 FROM history_fetched h WHERE h.user_id = a.user_id AND h.problem_slug = a.problem_slug)
        GROUP BY a.problem_slug
        ORDER BY MAX(a.attempted_at) DESC, MIN(a.source = 'leetcode-full')
    """, (uid,))]
    batch, remaining = todo[:HISTORY_BATCH], max(0, len(todo) - HISTORY_BATCH)

    def one(slug):
        try:
            return slug, _summarize_history(api.fetch_question_submissions(cookie, slug))
        except Exception:
            return slug, None
    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(one, batch))

    for slug, summary in results:
        if summary is None:          # request failed: try again next sync
            continue
        solved, tries, ts = summary
        if solved:
            conn.execute("""UPDATE attempts SET tries = ?, attempted_at = CASE WHEN attempted_at = 0 THEN ? ELSE attempted_at END
                            WHERE user_id = ? AND problem_slug = ? AND solved = 1 AND source IN ('leetcode', 'leetcode-full')""",
                         (tries, ts, uid, slug))
        elif solved is False:
            conn.execute("""UPDATE attempts SET tries = ?, attempted_at = ?
                            WHERE user_id = ? AND problem_slug = ? AND source = 'leetcode-tried'""", (tries, ts, uid, slug))
        conn.execute("INSERT OR IGNORE INTO history_fetched (user_id, problem_slug) VALUES (?, ?)", (uid, slug))
    return len(results), remaining


FULL_LIST_EVERY = 6 * 3600   # re-download the full solved / attempted lists at most this often


def sync_user(conn, user, full=False, quick=False):
    """Fetch your profile, recent solves and failures (with tries), and, with a
    cookie, your full solved and attempted lists with exact tries.

    Speed: the independent requests run in parallel, and the two full lists (the
    slow part, ~7 s) are only re-downloaded every FULL_LIST_EVERY seconds or when
    `full` is set. In between, the recent-solves feed catches anything new.

    quick: only read the recent solves and submissions (two requests) and store
    them. No profile, cookie check, full lists or histories, and the caller
    recomputes the ratings. Used when one problem was just solved or given up."""
    uid = user["id"]
    name = user["leetcode_username"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        profile_job = None if quick else pool.submit(api.fetch_user_profile, name)
        recent_job = pool.submit(api.fetch_recent_accepted, name)
        window_job = pool.submit(api.fetch_recent_submissions, name)
        # In this thread: it writes to the database.
        cookie = None if quick else _check_cookie(conn, user)
        profile = profile_job.result() if profile_job else None
        recent = recent_job.result()
        submissions = window_job.result()

    if profile:
        counts = {}
        for level in ("fundamental", "intermediate", "advanced"):
            for t in profile["tagProblemCounts"][level]:
                counts[t["tagSlug"]] = t["problemsSolved"]
        conn.execute("UPDATE users SET tag_counts = ? WHERE id = ?", (json.dumps(counts), uid))
        db.set_setting(conn, uid, "profile", json.dumps(profile["profile"]))
        user = db.get_user(conn)

    imported = tried_total = None
    last_full = int(db.get_setting(conn, uid, "last_full_import") or 0)
    if cookie and (full or time.time() - last_full > FULL_LIST_EVERY):
        with ThreadPoolExecutor(max_workers=2) as pool:
            solved_job = pool.submit(_safe, api.fetch_full_solved_list, cookie, "your full solved list")
            tried_job = pool.submit(_safe, api.fetch_tried_list, cookie, "your attempted-but-unsolved list")
            solved_slugs, tried_slugs = solved_job.result(), tried_job.result()
        if solved_slugs is not None:
            imported = _store_full_solved_list(conn, user, solved_slugs)
        if tried_slugs is not None:
            tried_total = _store_tried_list(conn, user, tried_slugs)
        if solved_slugs is not None and tried_slugs is not None:
            _reconcile(conn, uid, set(solved_slugs))
            db.set_setting(conn, uid, "last_full_import", str(int(time.time())))

    tries, failed = _read_window(submissions)
    new = 0
    for sub in recent:
        slug, t = sub["titleSlug"], tries.get(sub["titleSlug"])
        cur = conn.execute("""
            INSERT OR IGNORE INTO attempts (user_id, problem_slug, solved, tries, source, submission_id, attempted_at, applied)
            VALUES (?, ?, 1, ?, 'leetcode', ?, ?, 1)""", (uid, slug, t, sub["id"], int(sub["timestamp"])))
        if cur.rowcount:
            new += 1
        elif t:   # learned the tries for an attempt we already had
            conn.execute("UPDATE attempts SET tries = ? WHERE submission_id = ? AND tries IS NULL", (t, sub["id"]))
        # A full-list row (no date) is replaced by this dated one.
        conn.execute("DELETE FROM attempts WHERE user_id = ? AND problem_slug = ? AND source = 'leetcode-full'", (uid, slug))
        # LeetCode says solved: a hand-recorded give-up of it is wrong.
        conn.execute("DELETE FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 0 "
                     "AND source IN ('marked', 'manual')", (uid, slug))

    # Attempted but not solved (in the recent window): a give-up.
    for slug, (n, ts) in failed.items():
        exists = conn.execute("SELECT 1 FROM attempts WHERE user_id = ? AND problem_slug = ? AND (solved = 1 OR source = 'leetcode-tried')",
                              (uid, slug)).fetchone()
        if exists:
            conn.execute("UPDATE attempts SET tries = MAX(COALESCE(tries, 0), ?), attempted_at = MAX(attempted_at, ?) "
                         "WHERE user_id = ? AND problem_slug = ? AND source = 'leetcode-tried'", (n, ts, uid, slug))
        else:
            conn.execute("""INSERT INTO attempts (user_id, problem_slug, solved, tries, source, attempted_at, applied)
                            VALUES (?, ?, 0, ?, 'leetcode-tried', ?, 1)""", (uid, slug, n, ts))
    # Solved since: the earlier give-up becomes part of that solve's tries instead.
    conn.execute("""DELETE FROM attempts WHERE user_id = ? AND source = 'leetcode-tried' AND problem_slug IN
                    (SELECT problem_slug FROM attempts WHERE user_id = ? AND solved = 1)""", (uid, uid))

    histories = _fill_histories(conn, user, cookie) if cookie else None

    if not quick:
        db.set_setting(conn, uid, "last_synced", str(int(time.time())))
        skill_model.recompute(conn, user)
    msg = f"Fetched {len(recent)} recent solves ({new} new), {len(failed)} recent unsolved attempts."
    if imported is not None:
        msg += f" Full lists: {imported} solved, {tried_total} attempted but unsolved."
    if histories:
        msg += f" Read {histories[0]} submission histories ({histories[1]} left for later syncs)."
    print(msg)


def _reconcile(conn, uid, solved):
    """LeetCode is the source of truth. Once your full solved list was just
    downloaded, drop what you recorded by hand that it contradicts: a problem
    you marked solved (or logged as solved) that LeetCode doesn't show as
    solved, and a give-up recorded for a problem LeetCode shows as solved.
    Problems LeetCode knows nothing about are left alone (no conflict)."""
    drop = []
    for r in conn.execute("SELECT id, problem_slug, solved FROM attempts WHERE user_id = ? "
                          "AND source IN ('marked', 'manual', 'leetcode-full')", (uid,)):
        if bool(r["solved"]) != (r["problem_slug"] in solved):
            drop.append((r["id"],))
    conn.executemany("DELETE FROM attempts WHERE id = ?", drop)


def drop_conflicting_manual(conn, uid, slug, solved):
    """LeetCode's answer for one problem is known: remove hand-recorded attempts
    that disagree with it (and the redundant 'marked solved' row)."""
    conn.execute("DELETE FROM attempts WHERE user_id = ? AND problem_slug = ? "
                 "AND source IN ('marked', 'manual') AND (solved != ? OR source = 'marked')",
                 (uid, slug, int(solved)))


def leetcode_verdict(conn, user, slug):
    """What LeetCode itself says about one problem: ("solved" | "gave_up", tries),
    or (None, None) when it has no submissions for it.

    First from what the sync already stored (recent solves, full lists). With a
    cookie, otherwise from the problem's own submission history (one request),
    which is stored too, as a full sync would have."""
    uid = user["id"]
    row = conn.execute("""SELECT tries FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 1
                          AND source IN ('leetcode', 'leetcode-full') ORDER BY attempted_at DESC LIMIT 1""",
                       (uid, slug)).fetchone()
    if row:
        return "solved", row["tries"]
    row = conn.execute("SELECT tries FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 0 "
                       "AND source = 'leetcode-tried'", (uid, slug)).fetchone()
    if row:
        return "gave_up", row["tries"]
    cookie = db.get_setting(conn, uid, "leetcode_session")
    if not cookie:
        return None, None
    try:
        solved, tries, ts = _summarize_history(api.fetch_question_submissions(cookie, slug))
    except Exception:
        return None, None   # can't ask LeetCode right now: no verdict
    if solved is None:
        return None, None
    if solved:
        conn.execute("""INSERT INTO attempts (user_id, problem_slug, solved, tries, source, submission_id, attempted_at, applied)
                        SELECT ?, ?, 1, ?, 'leetcode-full', ?, ?, 1
                        WHERE NOT EXISTS (SELECT 1 FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 1)""",
                     (uid, slug, tries, f"full:{uid}:{slug}", ts, uid, slug))
    else:
        conn.execute("""INSERT INTO attempts (user_id, problem_slug, solved, tries, source, attempted_at, applied)
                        VALUES (?, ?, 0, ?, 'leetcode-tried', ?, 1)""", (uid, slug, tries, ts))
    conn.execute("INSERT OR IGNORE INTO history_fetched (user_id, problem_slug) VALUES (?, ?)", (uid, slug))
    return ("solved" if solved else "gave_up"), tries


def _check_cookie(conn, user):
    """Returns the cookie if it still works. LeetCode cookies expire (e.g. when you
    log out); then the app flags it so the dashboard can ask for a new one."""
    cookie = db.get_setting(conn, user["id"], "leetcode_session")
    if not cookie:
        return None
    try:
        ok = api.check_session_cookie(cookie)
    except Exception:
        return None   # network trouble: don't mark it expired
    db.set_setting(conn, user["id"], "cookie_expired", None if ok else "1")
    return cookie if ok else None


def _safe(fetch, cookie, what):
    try:
        return fetch(cookie)
    except Exception as exc:
        print(f"  could not fetch {what} ({exc})")
        return None


def _store_full_solved_list(conn, user, slugs):
    for slug in slugs:
        conn.execute("""
            INSERT INTO attempts (user_id, problem_slug, solved, source, submission_id, attempted_at, applied)
            SELECT ?, ?, 1, 'leetcode-full', ?, 0, 1
            WHERE NOT EXISTS (SELECT 1 FROM attempts WHERE user_id = ? AND problem_slug = ? AND solved = 1)
        """, (user["id"], slug, f"full:{user['id']}:{slug}", user["id"], slug))
    return len(slugs)


def _store_tried_list(conn, user, slugs):
    """Every problem attempted but never solved: each counts as a give-up."""
    for slug in slugs:
        conn.execute("""
            INSERT INTO attempts (user_id, problem_slug, solved, source, attempted_at, applied)
            SELECT ?, ?, 0, 'leetcode-tried', 0, 1
            WHERE NOT EXISTS (SELECT 1 FROM attempts WHERE user_id = ? AND problem_slug = ?
                              AND (solved = 1 OR source = 'leetcode-tried'))
        """, (user["id"], slug, user["id"], slug))
    return len(slugs)
