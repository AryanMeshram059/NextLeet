"""Catalog: subtopics (from taxonomy.json), interview lists, and problem mapping.

For every problem we store:
  - matched subtopics: what the problem trains (used for your ratings)
  - required subtopics: what you must know before it's recommended
    (= matched + the gate subtopic of each LeetCode tag)
  - importance: how often it shows up in interview lists, plus how loved it is
"""
import hashlib
import json
import math
import re
from functools import lru_cache
from pathlib import Path

TAXONOMY_PATH = Path(__file__).parent / "taxonomy.json"

# Interview-importance weight of each curated list.
LIST_WEIGHTS = {
    "neetcode-150": 1.0,
    "blind-75": 0.5,             # on top of NeetCode 150 (Blind 75 is a subset)
    "neetcode-all": 0.3,
    "top-interview-150": 1.0,
    "leetcode-75": 0.8,
    "top-100-liked": 0.8,
    "dynamic-programming": 0.3,
    "binary-search": 0.3,
    "graph-theory": 0.3,
}
BADGES = {"neetcode-150": "NeetCode 150", "blind-75": "Blind 75", "top-interview-150": "Top Interview 150",
          "leetcode-75": "LeetCode 75", "top-100-liked": "Top 100 Liked"}
STUDY_PLANS = ["top-interview-150", "leetcode-75", "top-100-liked", "dynamic-programming",
               "binary-search", "graph-theory"]
IMPORTANCE_CAP = 3.0


class Taxonomy:
    def __init__(self, raw):
        self.raw = raw
        self.subtopics = raw["subtopics"]
        self.by_id = {s["id"]: s for s in self.subtopics}
        self.order = {s["id"]: i for i, s in enumerate(self.subtopics)}
        self.always_known = set(raw.get("always_known", []))
        self.excluded_tags = set(raw.get("excluded_tags", []))
        self.gates = raw.get("gates", {})
        self.default_gate = raw.get("default_gate", "rare-advanced")
        self.categories = list(dict.fromkeys(s["category"] for s in self.subtopics))
        self._compiled = {s["id"]: [self._compile(r) for r in s.get("rules", [])] for s in self.subtopics}
        self._validate()

    @staticmethod
    def _compile(rule):
        return {"tags": set(rule.get("tags", [])), "any": set(rule.get("any", [])),
                "not": set(rule.get("not", [])),
                "title": re.compile(rule["title"], re.I) if rule.get("title") else None}

    def _validate(self):
        problems = []
        for s in self.subtopics:
            problems += [f"{s['id']}: unknown prereq '{p}'" for p in s.get("prereqs", []) if p not in self.by_id]
        problems += [f"gate '{t}' -> unknown subtopic '{g}'" for t, g in self.gates.items() if g not in self.by_id]
        if len(self.by_id) != len(self.subtopics):
            problems.append("duplicate subtopic ids")
        if problems:
            raise ValueError("taxonomy.json has errors:\n  " + "\n  ".join(problems))

    def match(self, slug, title, tags, list_groups):
        """Subtopics a problem trains, by the rules in taxonomy.json."""
        tags = set(tags)
        found = set()
        for s in self.subtopics:
            if slug in s.get("slugs", []) or any(g in list_groups for g in s.get("lists", [])):
                found.add(s["id"])
                continue
            for r in self._compiled[s["id"]]:
                if r["tags"] and not r["tags"] <= tags:
                    continue
                if r["any"] and not (r["any"] & tags):
                    continue
                if r["not"] & tags:
                    continue
                if r["title"] and not r["title"].search(title):
                    continue
                if not (r["tags"] or r["any"] or r["title"]):
                    continue
                found.add(s["id"])
                break
        return found

    def gates_for(self, tags):
        return {self.gates.get(t, self.default_gate) for t in tags}

    def search(self, text):
        """Plain-text match of what you typed to subtopics (no AI): aliases or
        names written inside the text win (longest first), then fuzzy matching."""
        import difflib
        key = text.strip().lower()
        if not key:
            return []
        singular = re.sub(r"(?<=[a-z])s\b", "", key)
        names = {}
        for s in self.subtopics:
            for n in [s["name"].lower(), s["id"].replace("-", " ")] + [a.lower() for a in s.get("aliases", [])]:
                names.setdefault(n, s["id"])
        if key in names:
            return [names[key]]
        inside = [n for n in names
                  if re.search(rf"(?<![a-z0-9]){re.escape(n)}(?![a-z0-9])", key)
                  or re.search(rf"(?<![a-z0-9]){re.escape(n)}(?![a-z0-9])", singular)]
        if inside:
            best = max(inside, key=len)
            return [names[best]]
        close = difflib.get_close_matches(key, list(names), n=1, cutoff=0.6)
        return [names[close[0]]] if close else []

    def find_all(self, text):
        """Every subtopic named inside a sentence ('graph and dp problems' -> both).
        Longer names win where matches overlap."""
        key = text.lower()
        names = {}
        for s in self.subtopics:
            for n in [s["name"].lower()] + [a.lower() for a in s.get("aliases", [])]:
                names.setdefault(n, s["id"])
        hits = []
        for n, sid in names.items():
            for m in re.finditer(rf"(?<![a-z0-9]){re.escape(n)}s?(?![a-z0-9])", key):
                hits.append((m.start(), m.end(), sid))
        hits.sort(key=lambda h: (-(h[1] - h[0]), h[0]))
        taken, found = [], []
        for start, end, sid in hits:
            if any(start < e and end > s for s, e in taken):
                continue
            taken.append((start, end))
            if sid not in found:
                found.append(sid)
        return found


@lru_cache(maxsize=1)
def _load(mtime):
    return Taxonomy(json.loads(TAXONOMY_PATH.read_text(encoding="utf-8")))


def taxonomy():
    return _load(TAXONOMY_PATH.stat().st_mtime)


MAPPING_VERSION = b"difficulty-pivot-70"   # change to force a re-map after formula changes


def taxonomy_hash():
    return hashlib.sha1(TAXONOMY_PATH.read_bytes() + MAPPING_VERSION).hexdigest()


def popularity(likes, dislikes):
    """0..1: how loved a problem is (classic interview problems have tens of thousands of likes)."""
    likes, dislikes = likes or 0, dislikes or 0
    if likes <= 0:
        return 0.0
    volume = min(1.0, max(0.0, (math.log10(likes) - 2) / 3))   # 100 likes -> 0, 100k -> 1
    ratio = likes / (likes + dislikes) if likes + dislikes else 0
    return volume * ratio


def rebuild_mapping(conn):
    """(Re)compute subtopics and importance for every problem. Fast (~1s), so it
    simply runs whenever taxonomy.json or the problem data changes."""
    import skill_model   # local import: skill_model imports this module
    tax = taxonomy()
    # Re-estimate difficulties that don't come from contests (the formula may have changed).
    for slug, diff, ac in conn.execute(
            "SELECT slug, difficulty, ac_rate FROM problems WHERE rating_source = 'estimated'").fetchall():
        conn.execute("UPDATE problems SET rating = ? WHERE slug = ?",
                     (skill_model.estimate_problem_rating(diff, ac), slug))
    tags_by = {}
    for r in conn.execute("SELECT problem_slug, tag_slug FROM problem_tags"):
        tags_by.setdefault(r[0], set()).add(r[1])
    lists_by = {}
    for r in conn.execute("SELECT problem_slug, list, grp FROM problem_lists"):
        lists_by.setdefault(r[0], set()).add((r[1], r[2]))

    conn.execute("DELETE FROM problem_subtopics")
    rows = []
    for p in conn.execute("SELECT slug, title, likes, dislikes FROM problems").fetchall():
        slug, tags = p["slug"], tags_by.get(p["slug"], set())
        memberships = lists_by.get(slug, set())
        groups = {f"{lst}:{grp}" for lst, grp in memberships if grp}
        excluded = bool(tags & tax.excluded_tags)

        matched = tax.match(slug, p["title"], tags, groups)
        gates = tax.gates_for(tags)
        specific = matched - tax.always_known
        if not specific:                      # nothing specific matched: credit the gate subtopics
            matched = (gates - tax.always_known) or (matched or {"basics"})
        required = matched | gates
        rows += [(slug, sid, int(sid in matched)) for sid in required]

        names = {lst for lst, _ in memberships}
        list_score = sum(LIST_WEIGHTS.get(n, 0) for n in names)
        importance = min(IMPORTANCE_CAP, list_score + 0.8 * popularity(p["likes"], p["dislikes"]))
        badges = [BADGES[n] for n in BADGES if n in names]
        conn.execute("UPDATE problems SET importance = ?, excluded = ?, badges = ? WHERE slug = ?",
                     (importance, int(excluded), json.dumps(badges), slug))
    conn.executemany("INSERT INTO problem_subtopics (problem_slug, subtopic_id, matched) VALUES (?, ?, ?)", rows)

    # share[s][t] = fraction of tag t's problems that train subtopic s.
    tag_total, pair = {}, {}
    trained = {}
    for slug, sid, m in rows:
        if m:
            trained.setdefault(slug, set()).add(sid)
    for slug, tags in tags_by.items():
        for t in tags:
            tag_total[t] = tag_total.get(t, 0) + 1
            for sid in trained.get(slug, ()):
                pair[(sid, t)] = pair.get((sid, t), 0) + 1
    conn.execute("DELETE FROM subtopic_tag_share")
    conn.executemany("INSERT INTO subtopic_tag_share (subtopic_id, tag_slug, share) VALUES (?, ?, ?)",
                     [(sid, t, n / tag_total[t]) for (sid, t), n in pair.items()])
    conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('taxonomy_hash', ?)", (taxonomy_hash(),))


def ensure_mapping(conn):
    """Re-map problems if taxonomy.json was edited since the last mapping."""
    if not conn.execute("SELECT 1 FROM problems LIMIT 1").fetchone():
        return
    row = conn.execute("SELECT value FROM meta WHERE key = 'taxonomy_hash'").fetchone()
    if row is None or row[0] != taxonomy_hash():
        rebuild_mapping(conn)
        import skill_model   # ratings depend on the mapping and on problem difficulties
        for user in conn.execute("SELECT * FROM users").fetchall():
            skill_model.recompute(conn, user)
