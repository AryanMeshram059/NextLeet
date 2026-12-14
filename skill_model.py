"""Skill model: one rating per subtopic, recomputed from your data each time.

    raw    = 1200 + volume + difficulty + quality
    rating = climb(raw) - rust

  volume      how many problems you've solved in the subtopic (the biggest part:
              0 -> 0, 10 -> +138, 20 -> +221, 40 -> +303, max +350)
  difficulty  a ladder: harder problems need more solves to count.
              Full credit for a band at 5 Easy, 10 Medium, 20 Hard solves
              (partial credit in between; a harder solve also counts toward
              every easier band).
              Demonstrated level: 1100 -> 1250 (Easy) -> 1650 (Medium) -> 2100 (Hard),
              turned into points as 0.75 x (level - 1500), so -300 .. +450.
  quality     on attempts the app tracked: clean solves (1-2 tries) raise it;
              more tries, hints and giving up lower it (at most +/-150)
  climb       higher ratings are harder to earn: points above 1800 count 3/4,
              above 2100 they count 1/2 (like chess K-factors 32 -> 24 -> 16)
  rust        only after 30 days without practice, 1 point a day, at most -80

Counts dominate and recency is a small correction, so one bad day can't sink
a subtopic you've solved 50 problems in. Every part is stored, so the app can
show exactly why a rating is what it is.
"""
import json
import math
import time
from datetime import date, datetime

import catalog
import db

BASE = 1200
VOLUME_MAX, VOLUME_SCALE = 350, 20
RUST_GRACE_DAYS, RUST_PER_DAY, RUST_MAX = 30, 1.0, 80
NEW_TOPIC_OFFSET = 150

DIFFICULTY_BASE = {"Easy": 1250, "Medium": 1650, "Hard": 2100}
ACCEPTANCE_PIVOT = 70        # acceptance rate (%) treated as normal for the label
ACCEPTANCE_SLOPE = 8         # rating points per % below the pivot

# Difficulty ladder: solves needed for full credit, and the level each band reaches.
LADDER_NEED = {"Easy": 5, "Medium": 10, "Hard": 20}
LADDER_START = 1100
LADDER_STEPS = {"Easy": 150, "Medium": 400, "Hard": 450}     # 1100 -> 1250 -> 1650 -> 2100
LADDER_SCALE, LADDER_MIN, LADDER_MAX = 0.75, -300, 450
DEFAULT_MIX = {"Easy": 0.3, "Medium": 0.55, "Hard": 0.15}    # if the profile is unknown

# Climb: share of rating points kept above each threshold.
CLIMB = [(1800, 0.75), (2100, 0.5)]


def estimate_problem_rating(difficulty, ac_rate):
    """For problems without a contest rating. With pivot 70%, a Medium accepted
    55% of the time is rated 120 points above the base: on 2,656 contest-rated
    problems this cut the mean error from -114 to +46 points (RMSE 245 -> 221)."""
    base = DIFFICULTY_BASE.get(difficulty, 1650)
    ac = ac_rate if ac_rate is not None else ACCEPTANCE_PIVOT
    return base + ACCEPTANCE_SLOPE * (ACCEPTANCE_PIVOT - ac)


def expected_score(user_rating, problem_rating):
    return 1 / (1 + 10 ** ((problem_rating - user_rating) / 400))


def actual_score(solved, tries, used_hint):
    """1-2 tries count as clean: one extra submission is usually a small slip."""
    if not solved:
        return 0.0
    if used_hint:
        return 0.55
    if tries is None:
        return 0.9
    if tries <= 2:
        return 1.0
    if tries <= 4:
        return 0.8
    return 0.65


def climb(raw):
    """Higher ratings are harder to earn: points above each threshold are
    compressed. With CLIMB = [(1800, 0.75), (2100, 0.5)]:
        raw 1700 -> 1700,  raw 2000 -> 1950,  raw 2200 -> 2075."""
    out = min(raw, CLIMB[0][0])
    for i, (threshold, keep) in enumerate(CLIMB):
        upper = CLIMB[i + 1][0] if i + 1 < len(CLIMB) else math.inf
        if raw > threshold:
            out += keep * (min(raw, upper) - threshold)
    return out


def ladder(band_counts):
    """Demonstrated level and per-band credit from Easy/Medium/Hard solve counts."""
    e, m, h = (band_counts.get(b, 0) for b in ("Easy", "Medium", "Hard"))
    # A harder solve also counts toward every easier band.
    credit = {"Easy": min(1.0, (e + m + h) / LADDER_NEED["Easy"]),
              "Medium": min(1.0, (m + h) / LADDER_NEED["Medium"]),
              "Hard": min(1.0, h / LADDER_NEED["Hard"])}
    level = LADDER_START + sum(LADDER_STEPS[b] * credit[b] for b in LADDER_NEED)
    points = max(LADDER_MIN, min(LADDER_MAX, LADDER_SCALE * (level - 1500)))
    return level, points, credit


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


def profile_mix(profile):
    """Your overall Easy/Medium/Hard split, used to estimate band counts per subtopic."""
    if not profile:
        return DEFAULT_MIX
    e, m, h = profile.get("easy", 0), profile.get("medium", 0), profile.get("hard", 0)
    total = e + m + h
    return {"Easy": e / total, "Medium": m / total, "Hard": h / total} if total else DEFAULT_MIX


def start_of_today():
    """Unix time of this morning's midnight (local time)."""
    return int(datetime.combine(date.today(), datetime.min.time()).timestamp())


def today_gains(conn, user):
    """{subtopic_id: rating points earned by attempts dated today}.

    The rating with every attempt, minus the rating as it would be without the
    attempts made today. It depends on when you solved things, not on when the
    app happened to sync, so catching up on yesterday's solves isn't 'today'."""
    now = {sid: r["rating"] for sid, r in _compute(conn, user).items()}
    before = {sid: r["rating"] for sid, r in _compute(conn, user, ignore_from=start_of_today()).items()}
    return {sid: now[sid] - before[sid] for sid in now if sid in before}


def recompute(conn, user):
    """Recompute every known subtopic's rating from scratch. Cheap (<0.1s), so
    it runs after every sync, log, hint change or topic change."""
    uid = user["id"]
    computed = _compute(conn, user)
    conn.execute("DELETE FROM subtopic_ratings WHERE user_id = ?", (uid,))
    for sid, r in computed.items():
        conn.execute("""INSERT INTO subtopic_ratings (user_id, subtopic_id, rating, solved_count, last_practiced, breakdown)
                        VALUES (?, ?, ?, ?, ?, ?)""",
                     (uid, sid, r["rating"], r["solved_count"], r["last_practiced"], json.dumps(r["breakdown"])))


def _compute(conn, user, ignore_from=None):
    """Every known subtopic's rating, as {subtopic_id: {...}}. Nothing is written.
    ignore_from: leave out attempts made at or after this unix time."""
    tax = catalog.taxonomy()
    uid = user["id"]
    known = {r[0] for r in conn.execute("SELECT subtopic_id FROM known_subtopics WHERE user_id = ?", (uid,))}
    known |= tax.always_known
    counts = json.loads(user["tag_counts"] or "{}")
    mix = profile_mix(json.loads(db.get_setting(conn, uid, "profile") or "null"))
    has_full = bool(conn.execute("SELECT 1 FROM attempts WHERE user_id = ? AND source = 'leetcode-full' LIMIT 1",
                                 (uid,)).fetchone())

    share = {}
    for sid, tag, sh in conn.execute("SELECT subtopic_id, tag_slug, share FROM subtopic_tag_share"):
        share.setdefault(sid, {})[tag] = sh
    # Every attempt, with the subtopics its problem trains.
    rows = conn.execute("""
        SELECT a.*, p.rating AS prating, p.difficulty AS plabel, ps.subtopic_id AS sid FROM attempts a
        JOIN problems p ON p.slug = a.problem_slug
        JOIN problem_subtopics ps ON ps.problem_slug = a.problem_slug AND ps.matched = 1
        WHERE a.user_id = ?""", (uid,)).fetchall()
    if ignore_from is not None:
        rows = [r for r in rows if not (r["attempted_at"] and r["attempted_at"] >= ignore_from)]
    by_sub = {}
    for r in rows:
        by_sub.setdefault(r["sid"], []).append(r)

    out = {}
    for sid in known:
        if sid not in tax.by_id:
            continue
        attempts = by_sub.get(sid, [])
        solved = {}
        for a in attempts:
            if a["solved"]:
                solved[a["problem_slug"]] = a["plabel"]
        tracked = len(solved)
        estimate = max([counts.get(t, 0) * s for t, s in share.get(sid, {}).items()] or [0])
        n = tracked if has_full else max(tracked, round(estimate))
        estimated = not has_full and n > tracked

        # Volume: how many.
        volume = VOLUME_MAX * (1 - math.exp(-n / VOLUME_SCALE))

        # Difficulty ladder: how many of each band. Exact when every solve is
        # known; otherwise the estimated count is split like your overall mix.
        bands = {b: sum(1 for lbl in solved.values() if lbl == b) for b in LADDER_NEED}
        if estimated:
            bands = {b: max(bands[b], round(n * mix[b])) for b in LADDER_NEED}
        level, difficulty, credit = ladder(bands)

        # Quality: only attempts that carry a signal (known tries, hint, or gave up).
        expect_at = climb(BASE + volume + difficulty)
        signals = [a for a in attempts if a["tries"] is not None or a["used_hint"] or not a["solved"]]
        if signals:
            q = sum(actual_score(a["solved"], a["tries"], a["used_hint"]) - expected_score(expect_at, a["prating"])
                    for a in signals) / len(signals)
            quality = max(-150, min(150, q * 300)) * len(signals) / (len(signals) + 4)
        else:
            quality = 0.0

        raw = BASE + volume + difficulty + quality
        rating = climb(raw)
        last = max([a["attempted_at"] for a in attempts if a["attempted_at"] and a["source"] != "marked"] or [0]) or None

        breakdown = {"solved": n, "tracked": tracked, "estimated": estimated,
                     "volume": round(volume), "difficulty": round(difficulty), "level": round(level),
                     "bands": bands, "need": LADDER_NEED,
                     "credit": {b: round(c, 2) for b, c in credit.items()},
                     "quality": round(quality), "signals": len(signals),
                     "climb": round(rating - raw)}
        out[sid] = {"rating": rating, "solved_count": n, "last_practiced": last, "breakdown": breakdown}
    return out
