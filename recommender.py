"""Recommender: picks what to solve next, without any AI.

Rules:
  1. Only problems whose required subtopics you've ALL learned.
  2. Never problems you've solved, marked solved, or hidden...
  3. ...except a small number of revision picks for subtopics you haven't
     practised in a long time: mostly NEW problems from those subtopics, and at
     most one problem you solved long ago.
  4. score = weakness x difficulty fit x just-learned bonus x interview importance
     - weakness uses the conservative rating (rating - deviation), so subtopics
       that aren't proven yet count as weak
     - fit peaks where your predicted chance of a clean solve is TARGET_SOLVE
  5. Problems you gave up on recently are skipped; older ones return as "Retry".
"""
import json
import math
import time
from collections import defaultdict

import catalog
import skill_model

TARGET_SOLVE = 0.6         # ideal predicted chance of a clean solve
FIT_WIDTH = 0.2            # how fast fit falls off away from the target
RETRY_AFTER_DAYS = 14      # a problem you gave up on can come back after this long
LEARNED_BONUS = 1.8        # subtopics you marked learned recently
LEARNED_WINDOW_DAYS = 14
IMPORTANCE_WEIGHT = 1.5    # multiplier = 1 + 1.5 x importance (importance is 0..3)
MAX_PER_SUBTOPIC = 2       # keep the list varied
STALE_DAYS = 30            # a subtopic needs revision after this long without practice
REVISIT_SOLVED_DAYS = 60   # only re-suggest a solved problem after this long


def _state(conn, user_id, now):
    tax = catalog.taxonomy()
    known_rows = conn.execute("SELECT subtopic_id, learned_at FROM known_subtopics WHERE user_id = ?", (user_id,)).fetchall()
    known = {r["subtopic_id"] for r in known_rows} | tax.always_known
    recent = {r["subtopic_id"] for r in known_rows if r["learned_at"] > now - LEARNED_WINDOW_DAYS * 86400}
    rows = conn.execute("SELECT * FROM subtopic_ratings WHERE user_id = ?", (user_id,)).fetchall()
    ratings = {r["subtopic_id"]: r for r in rows}
    eff = {sid: r["rating"] for sid, r in ratings.items()}
    dev = {sid: (r["deviation"] if r["deviation"] is not None else skill_model.PHI_MAX) for sid, r in ratings.items()}
    known_rows_r = [r for r in rows if r["subtopic_id"] in known]
    overall = skill_model.overall_rating(known_rows_r, now)
    # Conservative overall: same weighting, on rating - deviation.
    wsum = sum(1 + r["solved_count"] for r in known_rows_r)
    overall_cons = (sum((r["rating"] - dev[r["subtopic_id"]]) * (1 + r["solved_count"]) for r in known_rows_r) / wsum
                    if wsum else overall - skill_model.PHI_MAX)
    return tax, known, recent, ratings, eff, dev, overall, overall_cons


def stale_subtopics(tax, known, ratings, now):
    """Subtopics you HAVE practised before (solved > 0) but not for STALE_DAYS,
    fewest solved first. Subtopics you've never practised aren't 'revision'."""
    out = []
    for sid in known - tax.always_known:
        r = ratings.get(sid)
        if not r or not r["solved_count"]:
            continue
        last = r["last_practiced"]
        if last is None or now - last > STALE_DAYS * 86400:
            days = None if last is None else int((now - last) / 86400)
            out.append((sid, days, r["solved_count"]))
    # Revise what you've barely practised first, then what's been idle longest.
    out.sort(key=lambda x: (x[2], -(x[1] if x[1] is not None else 10 ** 6)))
    return out


def recommend(conn, user_id, limit=8, subtopics=None, difficulties=None, interview_only=False,
              extra_known=None, include_paid=False):
    """subtopics / difficulties / interview_only filter the list; extra_known lets an
    explicit request include a subtopic you haven't marked learned yet."""
    now = time.time()
    tax, known, recent, ratings, eff, dev, overall, overall_cons = _state(conn, user_id, now)
    known = known | set(extra_known or ())
    subtopics = set(subtopics or ())
    difficulties = set(difficulties or ())
    filtered = bool(subtopics or difficulties or interview_only)
    unknown_guess = overall - skill_model.NEW_TOPIC_OFFSET

    def rating_of(sid):
        return eff.get(sid, unknown_guess)

    def dev_of(sid):
        return dev.get(sid, skill_model.PHI_MAX)

    def conservative(sid):
        return rating_of(sid) - dev_of(sid)

    required, trains = defaultdict(set), defaultdict(set)
    for r in conn.execute("SELECT problem_slug, subtopic_id, matched FROM problem_subtopics"):
        required[r[0]].add(r[1])
        if r[2]:
            trains[r[0]].add(r[1])

    solved_at = {}
    for r in conn.execute("SELECT problem_slug, MAX(attempted_at) FROM attempts WHERE user_id = ? AND solved = 1 "
                          "GROUP BY problem_slug", (user_id,)):
        solved_at[r[0]] = r[1]
    hidden = {r[0] for r in conn.execute("SELECT problem_slug FROM hidden_problems WHERE user_id = ?", (user_id,))}
    gave_up = {r[0]: r[1] for r in conn.execute(
        "SELECT problem_slug, MAX(attempted_at) FROM attempts WHERE user_id = ? AND solved = 0 GROUP BY problem_slug",
        (user_id,))}

    problems = conn.execute("SELECT * FROM problems WHERE excluded = 0 AND (? OR paid_only = 0)",
                            (int(include_paid),)).fetchall()

    fresh, revisits = [], []
    for p in problems:
        slug = p["slug"]
        if slug in hidden or not required[slug] or not required[slug] <= known:
            continue
        subs = trains[slug] or required[slug]
        if subtopics and not (subs & subtopics):
            continue
        if difficulties and p["difficulty"] not in difficulties:
            continue
        if interview_only and (p["badges"] or "[]") == "[]":
            continue
        if slug in gave_up and slug not in solved_at and now - (gave_up[slug] or 0) < RETRY_AFTER_DAYS * 86400:
            continue   # gave up on it recently: give it a rest
        level = sum(rating_of(s) for s in subs) / len(subs)
        level_dev = sum(dev_of(s) for s in subs) / len(subs)
        weakest = min(subs, key=conservative)
        gap = overall_cons - conservative(weakest)
        weakness = 1 / (1 + math.exp(-gap / 120))
        p_solve = skill_model.predicted_solve(level, level_dev, p["rating"],
                                              skill_model.problem_deviation(p["rating_source"]))
        fit = math.exp(-((p_solve - TARGET_SOLVE) / FIT_WIDTH) ** 2)
        boosted = next((s for s in subs if s in recent), None)
        importance = 1 + IMPORTANCE_WEIGHT * (p["importance"] or 0)
        score = weakness * fit * importance * (LEARNED_BONUS if boosted else 1.0)
        item = {"problem": p, "score": score, "subs": subs, "weakest": weakest, "boosted": boosted,
                "fit": fit, "importance": importance, "p_solve": p_solve, "retry": slug in gave_up}
        if slug in solved_at:
            if now - (solved_at[slug] or 0) > REVISIT_SOLVED_DAYS * 86400:
                revisits.append(item)
        else:
            fresh.append(item)
    fresh.sort(key=lambda s: s["score"], reverse=True)

    def name(sid):
        return tax.by_id[sid]["name"] if sid in tax.by_id else sid

    def label(item, kind, focus, extra=None):
        p = item["problem"]
        if kind == "learned":
            reason = f"You just learned {name(focus)}"
        elif kind == "revision":
            reason = f"Revision: you haven't practised {name(focus)} " + (f"in {extra} days" if extra else "recently")
        elif kind == "revisit":
            days = int((now - (solved_at.get(p['slug']) or 0)) / 86400)
            reason = f"Revisit: you solved this {'long ago' if days > 3650 else f'{days} days ago'}; {name(focus)} is getting rusty"
        elif focus not in eff:
            reason = f"{name(focus)} is new for you: a gentle first try"
        elif overall_cons - conservative(focus) > 40:
            unproven = dev_of(focus) > 150
            reason = (f"{name(focus)} is {'not proven yet' if unproven else 'a weak spot'} "
                      f"({rating_of(focus):.0f} ± {dev_of(focus):.0f} vs your {overall:.0f} average)")
        else:
            reason = f"Good stretch in {name(focus)} ({rating_of(focus):.0f} ± {dev_of(focus):.0f})"
        if kind in ("practice", "learned"):
            reason += f" · ~{round(item['p_solve'] * 100)}% chance of a clean solve"
            if item.get("retry"):
                reason = "Retry: you attempted this before without solving it. " + reason
        return {"problem": p, "kind": kind, "reason": reason, "subtopic": focus, "subtopic_name": name(focus),
                "subtopics": sorted(name(s) for s in item["subs"]), "badges": json.loads(p["badges"] or "[]")}

    main, revision, used, per_sub = [], [], set(), defaultdict(int)

    def take(item, kind, focus, extra=None):
        used.add(item["problem"]["slug"])
        per_sub[focus] += 1
        (revision if kind in ("revision", "revisit") else main).append(label(item, kind, focus, extra))

    # Revision slots: a small share of the list, only for long-unpractised subtopics.
    revision_slots = 0 if filtered else (2 if limit >= 6 else 1)
    stale = [s for s in stale_subtopics(tax, known, ratings, now) if s[0] not in recent]
    if revision_slots:
        stale_ids = [s[0] for s in stale]
        days_of = {s[0]: s[1] for s in stale}
        # 1) a NEW problem from the most neglected stale subtopics
        for sid in stale_ids[:5]:
            cand = next((i for i in fresh if sid in i["subs"] and i["problem"]["slug"] not in used), None)
            if cand:
                take(cand, "revision", sid, days_of[sid])
                break
        # 2) at most one problem you solved long ago, from a stale subtopic
        if len(revision) < revision_slots:
            pool = [i for i in revisits if i["subs"] & set(stale_ids)]
            pool.sort(key=lambda i: i["importance"] * i["fit"], reverse=True)
            if pool:
                focus = next(s for s in stale_ids if s in pool[0]["subs"])
                take(pool[0], "revisit", focus)

    # Main picks fill the rest; revision picks go at the end of the list.
    for item in fresh:
        if len(main) + len(revision) >= limit:
            break
        slug = item["problem"]["slug"]
        if slug in used:
            continue
        asked = sorted(item["subs"] & subtopics)
        focus = (asked[0] if asked else None) or item["boosted"] or item["weakest"]
        if per_sub[focus] >= MAX_PER_SUBTOPIC and not filtered:
            continue
        take(item, "learned" if item["boosted"] and not filtered else "practice", focus)
    return main + revision, overall


def learn_next(conn, user_id, limit=5):
    """Subtopics to learn next: not known yet, all prerequisites known.
    Ordered by roadmap position, with how many interview problems each unlocks."""
    tax = catalog.taxonomy()
    known = {r[0] for r in conn.execute("SELECT subtopic_id FROM known_subtopics WHERE user_id = ?", (user_id,))}
    known |= tax.always_known
    interview = defaultdict(int)
    for r in conn.execute("""SELECT ps.subtopic_id, COUNT(*) FROM problem_subtopics ps
                             JOIN problems p ON p.slug = ps.problem_slug
                             WHERE ps.matched = 1 AND p.badges != '[]' AND p.excluded = 0
                             GROUP BY ps.subtopic_id"""):
        interview[r[0]] = r[1]
    ready = [s for s in tax.subtopics
             if s["id"] not in known and s["id"] != "rare-advanced" and all(p in known for p in s.get("prereqs", []))]
    ready.sort(key=lambda s: tax.order[s["id"]])
    return [{"id": s["id"], "name": s["name"], "category": s["category"],
             "prereqs": [tax.by_id[p]["name"] for p in s.get("prereqs", [])],
             "interview_problems": interview[s["id"]]} for s in ready[:limit]]
