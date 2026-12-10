"""Skill model: one rating per subtopic, recomputed from your data each time.

    rating = 1200 + volume + difficulty + quality - rust

  volume      how many problems you've solved in the subtopic (the biggest part:
              0 -> 0, 10 -> +138, 20 -> +221, 40 -> +303, max +350)
  difficulty  how hard they were: your solved problems' difficulty ratings,
              blended with your overall profile when the app has few examples
  quality     on attempts the app tracked: clean first tries raise it; many
              tries, hints and giving up lower it (at most +/-150)
  rust        only after 30 days without practice, 1 point a day, at most -80

Counts dominate and recency is a small correction, so one bad day can't sink
a subtopic you've solved 50 problems in. Every part is stored, so the app can
show exactly why a rating is what it is.
"""
import json
import math
import time

import catalog
import db

BASE = 1200
VOLUME_MAX, VOLUME_SCALE = 350, 20
RUST_GRACE_DAYS, RUST_PER_DAY, RUST_MAX = 30, 1.0, 80
NEW_TOPIC_OFFSET = 150
DIFFICULTY_BASE = {"Easy": 1250, "Medium": 1650, "Hard": 2100}


def estimate_problem_rating(difficulty, ac_rate):
    base = DIFFICULTY_BASE.get(difficulty, 1650)
    ac = ac_rate if ac_rate is not None else 50
    return base + (50 - ac) * 8


def expected_score(user_rating, problem_rating):
    return 1 / (1 + 10 ** ((problem_rating - user_rating) / 400))


def actual_score(solved, tries, used_hint):
    if not solved:
        return 0.0
    if used_hint:
        return 0.55
    if tries is None:
        return 0.9
    if tries <= 1:
        return 1.0
    if tries <= 3:
        return 0.8
    return 0.65


def rust(last_practiced, now=None):
    if not last_practiced:
        return 0.0
    idle = ((now or time.time()) - last_practiced) / 86400 - RUST_GRACE_DAYS
    return 0.0 if idle <= 0 else min(RUST_MAX, idle * RUST_PER_DAY)


def effective_rating(rating, last_practiced, now=None):
    return rating - rust(last_practiced, now)


def overall_rating(rows, now=None):
    """Average across subtopics, weighted by how much you've solved in each."""
    weighted = [(effective_rating(r["rating"], r["last_practiced"], now), 1 + r["solved_count"]) for r in rows]
    if not weighted:
        return BASE
    return sum(r * w for r, w in weighted) / sum(w for _, w in weighted)


def new_topic_rating(conn, user_id):
    rows = conn.execute("SELECT * FROM subtopic_ratings WHERE user_id = ?", (user_id,)).fetchall()
    return overall_rating(rows) - NEW_TOPIC_OFFSET if rows else BASE


def trained_subtopics(conn, slug):
    return [r[0] for r in conn.execute(
        "SELECT subtopic_id FROM problem_subtopics WHERE problem_slug = ? AND matched = 1", (slug,))]


def profile_level(profile):
    """Typical difficulty of what you solve, from your public LeetCode profile:
    your Easy/Medium/Hard mix, blended with your contest rating if you have one."""
    if not profile:
        return 1500
    e, m, h = profile.get("easy", 0), profile.get("medium", 0), profile.get("hard", 0)
    level = (e * 1250 + m * 1650 + h * 2100) / (e + m + h) if e + m + h else 1500
    if profile.get("contest_rating") and profile.get("contests", 0) >= 3:
        level = (level + profile["contest_rating"]) / 2
    return level


def recompute(conn, user):
    """Recompute every known subtopic's rating from scratch. Cheap (<0.1s), so
    it runs after every sync, log, hint change or topic change."""
    tax = catalog.taxonomy()
    uid = user["id"]
    known = {r[0] for r in conn.execute("SELECT subtopic_id FROM known_subtopics WHERE user_id = ?", (uid,))}
    known |= tax.always_known
    counts = json.loads(user["tag_counts"] or "{}")
    prior = profile_level(json.loads(db.get_setting(conn, uid, "profile") or "null"))
    has_full = bool(conn.execute("SELECT 1 FROM attempts WHERE user_id = ? AND source = 'leetcode-full' LIMIT 1",
                                 (uid,)).fetchone())

    share = {}
    for sid, tag, sh in conn.execute("SELECT subtopic_id, tag_slug, share FROM subtopic_tag_share"):
        share.setdefault(sid, {})[tag] = sh
    # Every attempt, with the subtopics its problem trains.
    rows = conn.execute("""
        SELECT a.*, p.rating AS prating, ps.subtopic_id AS sid FROM attempts a
        JOIN problems p ON p.slug = a.problem_slug
        JOIN problem_subtopics ps ON ps.problem_slug = a.problem_slug AND ps.matched = 1
        WHERE a.user_id = ?""", (uid,)).fetchall()
    by_sub = {}
    for r in rows:
        by_sub.setdefault(r["sid"], []).append(r)

    conn.execute("DELETE FROM subtopic_ratings WHERE user_id = ?", (uid,))
    for sid in known:
        if sid not in tax.by_id:
            continue
        attempts = by_sub.get(sid, [])
        solved = {}
        for a in attempts:
            if a["solved"]:
                solved[a["problem_slug"]] = a["prating"]
        tracked = len(solved)
        estimate = max([counts.get(t, 0) * s for t, s in share.get(sid, {}).items()] or [0])
        n = tracked if has_full else max(tracked, round(estimate))

        volume = VOLUME_MAX * (1 - math.exp(-n / VOLUME_SCALE))
        top = sorted(solved.values(), reverse=True)[:10]
        k = len(top)
        avg = (k * (sum(top) / k) + 5 * prior) / (k + 5) if k else prior
        difficulty = max(-200, min(350, (avg - 1500) * 0.8)) * (1 - math.exp(-n / 10))
        base = BASE + volume + difficulty

        # Quality: only attempts that carry a signal (known tries, hint, or gave up).
        signals = [a for a in attempts if a["tries"] is not None or a["used_hint"] or not a["solved"]]
        if signals:
            q = sum(actual_score(a["solved"], a["tries"], a["used_hint"]) - expected_score(base, a["prating"])
                    for a in signals) / len(signals)
            quality = max(-150, min(150, q * 300)) * len(signals) / (len(signals) + 4)
        else:
            quality = 0.0
        last = max([a["attempted_at"] for a in attempts if a["attempted_at"] and a["source"] != "marked"] or [0]) or None

        breakdown = {"solved": n, "tracked": tracked, "estimated": not has_full and n > tracked,
                     "volume": round(volume), "difficulty": round(difficulty), "avg_difficulty": round(avg),
                     "quality": round(quality), "signals": len(signals)}
        conn.execute("""INSERT INTO subtopic_ratings (user_id, subtopic_id, rating, solved_count, last_practiced, breakdown)
                        VALUES (?, ?, ?, ?, ?, ?)""",
                     (uid, sid, base + quality, n, last, json.dumps(breakdown)))
