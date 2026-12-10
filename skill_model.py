"""Skill model: a Bayesian Bradley-Terry (Glicko) rating per subtopic.

Every attempt is a "game" between you, in one subtopic, and a problem whose
difficulty b is a fixed anchor (contest-derived where available). Each subtopic
carries two numbers, as in Glickman's Glicko system:

  mu   your rating: the problem difficulty you solve cleanly about half the time
  phi  the rating deviation: how unsure the estimate is (+/-), 350 = no idea

  1. Start from a prior: mu = your profile level (Easy/Medium/Hard mix and
     contest rating), phi = 350.
  2. Replay your attempts oldest first. Each one moves mu by an amount that is
     large when phi is large (little is known yet) and small once phi is small.
  3. Between attempts phi grows with idle time (abilities change); mu does not
     drop, so solved volume is never "forgotten" by the number itself.

Outcomes are scored like chess results: clean solve 1, solve after retries
0.75 (2-3 tries) or 0.5 (4+), solve with unknown tries 0.9, gave up 0. A hint
is modelled like the advantage of the white pieces: it adds HINT_ADVANTAGE to
your strength for that attempt, so a hinted solve proves less.

Without your full solved list, LeetCode's per-tag counts are turned into
"pseudo-solves" against problems of your typical difficulty. They raise mu and
shrink phi, but are scored 0.8 (tries unknown, failures unseen), so a rating
can't run away on volume alone: it levels off about 250 points above your
typical difficulty, where you'd solve ~80% of such problems cleanly.
"""
import json
import math
import time

import catalog
import db

PHI_MAX = 350.0              # deviation of a rating we know nothing about
PHI_CONTEST = 50.0           # deviation of a contest-rated problem's difficulty
PHI_ESTIMATED = 200.0        # deviation of a difficulty estimated from label + acceptance
PHI_PSEUDO = 100.0           # deviation of the "typical problem" in a pseudo-solve
SCORE_PSEUDO = 0.8           # pseudo-solves: tries unknown, and failures are never seen
TIME_C = 12.8                # phi grows by sqrt(c^2 * days): 50 -> 350 in about two years
HINT_ADVANTAGE = 150.0       # rating points a hint is worth, like white's advantage
UNDATED_AGE_DAYS = 30        # assumed age of evidence without a date (tag counts, full list)
Q = math.log(10) / 400

DIFFICULTY_BASE = {"Easy": 1250, "Medium": 1650, "Hard": 2100}
ACCEPTANCE_PIVOT = 70        # acceptance rate (%) treated as normal for the label
ACCEPTANCE_SLOPE = 8         # rating points per % below the pivot

SCORE_CLEAN, SCORE_RETRY, SCORE_MANY, SCORE_UNKNOWN, SCORE_GAVE_UP = 1.0, 0.75, 0.5, 0.9, 0.0
NEW_TOPIC_OFFSET = 150


def estimate_problem_rating(difficulty, ac_rate):
    """For problems without a contest rating. With pivot 70%, a Medium accepted
    55% of the time is rated 120 points above the base: on 2,656 contest-rated
    problems this cut the mean error from -114 to +46 points (RMSE 245 -> 221)."""
    base = DIFFICULTY_BASE.get(difficulty, 1650)
    ac = ac_rate if ac_rate is not None else ACCEPTANCE_PIVOT
    return base + ACCEPTANCE_SLOPE * (ACCEPTANCE_PIVOT - ac)


def g(phi):
    """Glicko damping: an uncertain opponent tells us less about you."""
    return 1 / math.sqrt(1 + 3 * Q * Q * phi * phi / (math.pi ** 2))


def expected_score(mu, b, phi_opponent=0.0, advantage=0.0):
    return 1 / (1 + 10 ** (-g(phi_opponent) * (mu + advantage - b) / 400))


def predicted_solve(mu, phi, b, phi_problem):
    """Chance of a clean solve, accounting for both your and the problem's uncertainty."""
    return expected_score(mu, b, math.sqrt(phi * phi + phi_problem * phi_problem))


def outcome_score(solved, tries, used_hint):
    if not solved:
        return SCORE_GAVE_UP
    if tries is None:
        return SCORE_UNKNOWN
    if tries <= 1:
        return SCORE_CLEAN
    if tries <= 3:
        return SCORE_RETRY
    return SCORE_MANY


def glicko_update(mu, phi, games):
    """One Glicko rating period. games = [(b, phi_b, score, advantage)]."""
    if not games:
        return mu, phi
    v_inv = 0.0
    delta = 0.0
    for b, phi_b, s, adv in games:
        gb = g(phi_b)
        e = expected_score(mu, b, phi_b, adv)
        v_inv += Q * Q * gb * gb * e * (1 - e)
        delta += gb * (s - e)
    denom = 1 / (phi * phi) + v_inv
    return mu + (Q / denom) * delta, math.sqrt(1 / denom)


def inflate(phi, days):
    if days <= 0:
        return phi
    return min(PHI_MAX, math.sqrt(phi * phi + TIME_C * TIME_C * days))


def profile_level(profile):
    """Typical difficulty of what you solve, from your public LeetCode profile."""
    if not profile:
        return 1500
    e, m, h = profile.get("easy", 0), profile.get("medium", 0), profile.get("hard", 0)
    level = (e * 1250 + m * 1650 + h * 2100) / (e + m + h) if e + m + h else 1500
    if profile.get("contest_rating") and profile.get("contests", 0) >= 3:
        level = (level + profile["contest_rating"]) / 2
    return level


def problem_deviation(rating_source):
    return PHI_CONTEST if rating_source == "contest" else PHI_ESTIMATED


# ---------- small helpers used elsewhere ----------

def effective_rating(rating, last_practiced=None, now=None):
    """Kept for callers: inactivity now widens the deviation instead of lowering the rating."""
    return rating


def overall_rating(rows, now=None):
    """Average across subtopics, weighted by how much you've solved in each."""
    weighted = [(r["rating"], 1 + r["solved_count"]) for r in rows]
    if not weighted:
        return 1500
    return sum(r * w for r, w in weighted) / sum(w for _, w in weighted)


def new_topic_rating(conn, user_id):
    rows = conn.execute("SELECT * FROM subtopic_ratings WHERE user_id = ?", (user_id,)).fetchall()
    return overall_rating(rows) - NEW_TOPIC_OFFSET if rows else 1500


def trained_subtopics(conn, slug):
    return [r[0] for r in conn.execute(
        "SELECT subtopic_id FROM problem_subtopics WHERE problem_slug = ? AND matched = 1", (slug,))]


# ---------- the model ----------

def rate_subtopic(prior, attempts, pseudo_solves, now):
    """Replay one subtopic's history. attempts: dicts with b, phi_b, solved,
    tries, used_hint, at (unix time, 0 = unknown date). Returns (mu, phi, stats)."""
    mu, phi = prior, PHI_MAX
    stats = {"clean": 0, "retries": 0, "hints": 0, "gave_up": 0, "unknown_tries": 0}

    def tally(a):
        if not a["solved"]:
            stats["gave_up"] += 1
        elif a["used_hint"]:
            stats["hints"] += 1
        elif a["tries"] is None:
            stats["unknown_tries"] += 1
        elif a["tries"] <= 1:
            stats["clean"] += 1
        else:
            stats["retries"] += 1

    # 1) Undated evidence first: pseudo-solves (estimated volume), then undated real attempts.
    for _ in range(pseudo_solves):
        mu, phi = glicko_update(mu, phi, [(prior, PHI_PSEUDO, SCORE_PSEUDO, 0.0)])
    undated = [a for a in attempts if not a["at"]]
    dated = sorted((a for a in attempts if a["at"]), key=lambda a: a["at"])
    for a in undated:
        tally(a)
        mu, phi = glicko_update(mu, phi, [(a["b"], a["phi_b"], outcome_score(a["solved"], a["tries"], a["used_hint"]),
                                          HINT_ADVANTAGE if a["used_hint"] else 0.0)])
    # 2) Dated attempts in order; uncertainty grows with the gaps between them.
    #    Undated evidence is treated as UNDATED_AGE_DAYS older than the first dated
    #    attempt (or than today), so every subtopic ages by the same rule.
    has_undated = pseudo_solves > 0 or bool(undated)
    last = ((dated[0]["at"] if dated else now) - UNDATED_AGE_DAYS * 86400) if has_undated else None
    for a in dated:
        tally(a)
        if last is not None:
            phi = inflate(phi, (a["at"] - last) / 86400)
        mu, phi = glicko_update(mu, phi, [(a["b"], a["phi_b"], outcome_score(a["solved"], a["tries"], a["used_hint"]),
                                          HINT_ADVANTAGE if a["used_hint"] else 0.0)])
        last = a["at"]
    # 3) Up to today.
    idle_days = (now - last) / 86400 if last else 0
    phi = inflate(phi, idle_days)
    last_dated = dated[-1]["at"] if dated else None
    return mu, phi, stats, last_dated


def recompute(conn, user):
    """Recompute every known subtopic's (mu, phi) from scratch. Fast (well under a
    second), so it runs after every sync, log, hint change or topic change."""
    tax = catalog.taxonomy()
    uid = user["id"]
    now = time.time()
    known = {r[0] for r in conn.execute("SELECT subtopic_id FROM known_subtopics WHERE user_id = ?", (uid,))}
    known |= tax.always_known
    counts = json.loads(user["tag_counts"] or "{}")
    prior = profile_level(json.loads(db.get_setting(conn, uid, "profile") or "null"))
    has_full = bool(conn.execute("SELECT 1 FROM attempts WHERE user_id = ? AND source = 'leetcode-full' LIMIT 1",
                                 (uid,)).fetchone())

    share = {}
    for sid, tag, sh in conn.execute("SELECT subtopic_id, tag_slug, share FROM subtopic_tag_share"):
        share.setdefault(sid, {})[tag] = sh
    rows = conn.execute("""
        SELECT a.*, p.rating AS prating, p.rating_source AS psource, ps.subtopic_id AS sid FROM attempts a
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
        # One record per problem: its latest attempt (a later solve supersedes an earlier give-up).
        latest = {}
        for r in by_sub.get(sid, []):
            key = r["problem_slug"]
            if key not in latest or (r["solved"], r["attempted_at"]) > (latest[key]["solved"], latest[key]["attempted_at"]):
                latest[key] = r
        attempts = [{"b": r["prating"], "phi_b": problem_deviation(r["psource"]), "solved": r["solved"],
                     "tries": r["tries"], "used_hint": r["used_hint"],
                     "at": r["attempted_at"] if r["source"] != "marked" else 0} for r in latest.values()]
        tracked = sum(1 for a in attempts if a["solved"])
        estimate = max([counts.get(t, 0) * s for t, s in share.get(sid, {}).items()] or [0])
        n = tracked if has_full else max(tracked, round(estimate))
        pseudo = 0 if has_full else max(0, n - tracked)

        mu, phi, st, last = rate_subtopic(prior, attempts, pseudo, now)
        breakdown = {"model": "glicko", "prior": round(prior), "solved": n, "tracked": tracked,
                     "estimated": pseudo > 0, "pseudo": pseudo, "attempts": len(attempts),
                     "deviation": round(phi), "provisional": phi > 150, **st}
        conn.execute("""INSERT INTO subtopic_ratings
                        (user_id, subtopic_id, rating, solved_count, last_practiced, breakdown, deviation)
                        VALUES (?, ?, ?, ?, ?, ?, ?)""",
                     (uid, sid, mu, n, last, json.dumps(breakdown), phi))
