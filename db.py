"""Database layer: one SQLite file, every per-user row tagged with user_id.

Only one user exists for now (id = 1), but the user_id column is already in
place so multiple users can be added later without changing the schema.
"""
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path(__file__).parent / "data" / "coach.db"
SCHEMA_VERSION = 5   # bump when the schema changes (see _migrate)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id                INTEGER PRIMARY KEY,
    leetcode_username TEXT NOT NULL UNIQUE,
    tag_counts        TEXT,                 -- JSON {tag_slug: solved count} from LeetCode
    onboarded         INTEGER DEFAULT 0,    -- 1 once you've picked your known topics
    created_at        INTEGER DEFAULT (strftime('%s','now'))
);

-- Shared by all users: every LeetCode problem, stored once.
CREATE TABLE IF NOT EXISTS problems (
    slug          TEXT PRIMARY KEY,
    frontend_id   TEXT,
    title         TEXT NOT NULL,
    difficulty    TEXT NOT NULL,
    ac_rate       REAL,
    paid_only     INTEGER DEFAULT 0,
    likes         INTEGER DEFAULT 0,
    dislikes      INTEGER DEFAULT 0,
    rating        REAL,                     -- Elo-style difficulty
    rating_source TEXT,                     -- 'contest' or 'estimated'
    importance    REAL DEFAULT 0,           -- interview lists + popularity
    badges        TEXT DEFAULT '[]',        -- JSON list, e.g. ["NeetCode 150"]
    excluded      INTEGER DEFAULT 0         -- SQL/shell/concurrency: not DSA
);

CREATE TABLE IF NOT EXISTS problem_tags (
    problem_slug TEXT NOT NULL,
    tag_slug     TEXT NOT NULL,
    tag_name     TEXT NOT NULL,
    PRIMARY KEY (problem_slug, tag_slug)
);

-- Curated lists a problem appears in (NeetCode 150, Top Interview 150, ...).
CREATE TABLE IF NOT EXISTS problem_lists (
    problem_slug TEXT NOT NULL,
    list         TEXT NOT NULL,
    grp          TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (problem_slug, list, grp)
);

-- Which subtopics each problem requires; matched = 1 if it also trains that subtopic.
CREATE TABLE IF NOT EXISTS problem_subtopics (
    problem_slug TEXT NOT NULL,
    subtopic_id  TEXT NOT NULL,
    matched      INTEGER NOT NULL,
    PRIMARY KEY (problem_slug, subtopic_id)
);
CREATE INDEX IF NOT EXISTS idx_ps_subtopic ON problem_subtopics (subtopic_id);

-- Per user: subtopics you know. learned_at = 0 for ones picked at sign-up,
-- otherwise when you marked them learned (recent ones get a boost).
CREATE TABLE IF NOT EXISTS known_subtopics (
    user_id     INTEGER NOT NULL REFERENCES users(id),
    subtopic_id TEXT NOT NULL,
    learned_at  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, subtopic_id)
);

-- Per user: skill rating in each subtopic.
CREATE TABLE IF NOT EXISTS subtopic_ratings (
    user_id        INTEGER NOT NULL REFERENCES users(id),
    subtopic_id    TEXT NOT NULL,
    rating         REAL NOT NULL,
    solved_count   INTEGER DEFAULT 0,
    last_practiced INTEGER,                 -- unix time, NULL if unknown
    breakdown      TEXT,                    -- JSON: how the rating was computed
    deviation      REAL,                    -- rating deviation (Glicko RD): the +/- uncertainty
    PRIMARY KEY (user_id, subtopic_id)
);

-- Per user: problems whose full submission history was already read (with the
-- cookie), so later syncs don't fetch it again.
CREATE TABLE IF NOT EXISTS history_fetched (
    user_id      INTEGER NOT NULL REFERENCES users(id),
    problem_slug TEXT NOT NULL,
    PRIMARY KEY (user_id, problem_slug)
);

-- Share of each tag's problems that belong to a subtopic: used to estimate
-- how many problems you've solved in a subtopic from LeetCode's per-tag counts.
CREATE TABLE IF NOT EXISTS subtopic_tag_share (
    subtopic_id TEXT NOT NULL,
    tag_slug    TEXT NOT NULL,
    share       REAL NOT NULL,
    PRIMARY KEY (subtopic_id, tag_slug)
);

-- Per user: every attempt, from LeetCode, logged by hand, or marked solved.
CREATE TABLE IF NOT EXISTS attempts (
    id            INTEGER PRIMARY KEY,
    user_id       INTEGER NOT NULL REFERENCES users(id),
    problem_slug  TEXT NOT NULL,
    solved        INTEGER NOT NULL,
    tries         INTEGER,
    used_hint     INTEGER DEFAULT 0,
    source        TEXT NOT NULL,            -- 'leetcode', 'leetcode-full', 'manual', 'marked'
    submission_id TEXT UNIQUE,
    attempted_at  INTEGER NOT NULL,         -- unix time; 0 = unknown
    applied       INTEGER DEFAULT 0         -- 1 once the skill model used it
);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts (user_id, problem_slug);

-- Per user: problems you asked not to see again.
CREATE TABLE IF NOT EXISTS hidden_problems (
    user_id      INTEGER NOT NULL REFERENCES users(id),
    problem_slug TEXT NOT NULL,
    hidden_at    INTEGER NOT NULL,
    PRIMARY KEY (user_id, problem_slug)
);

-- Subtopics a user corrected for a problem (the shared mapping guessed wrong).
-- Re-applied whenever the mapping is rebuilt. Shared like the mapping itself.
CREATE TABLE IF NOT EXISTS subtopic_overrides (
    problem_slug TEXT NOT NULL,
    subtopic_id  TEXT NOT NULL,
    PRIMARY KEY (problem_slug, subtopic_id)
);

CREATE TABLE IF NOT EXISTS rating_history (
    user_id INTEGER NOT NULL REFERENCES users(id),
    day     TEXT NOT NULL,
    overall REAL NOT NULL,
    PRIMARY KEY (user_id, day)
);

-- Per user settings: OpenRouter key, LeetCode session cookie.
CREATE TABLE IF NOT EXISTS settings (
    user_id INTEGER NOT NULL,
    key     TEXT NOT NULL,
    value   TEXT,
    PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
"""


class NoUserError(LookupError):
    pass


def _migrate(conn):
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version == SCHEMA_VERSION:
        return
    tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
    if version in (2, 3, 4):
        # Upgrades that keep your data. Columns are added only if missing, so
        # switching between git branches (which may reset user_version) is safe.
        # 4 -> 5 only adds a table (subtopic_overrides).
        cols = {r[1] for r in conn.execute("PRAGMA table_info(subtopic_ratings)")}
        if "breakdown" not in cols:   # 2 -> 3: rating breakdowns
            conn.execute("ALTER TABLE subtopic_ratings ADD COLUMN breakdown TEXT")
        if "deviation" not in cols:   # 3 -> 4: rating deviations, submission-history cache
            conn.execute("ALTER TABLE subtopic_ratings ADD COLUMN deviation REAL")
        conn.executescript(SCHEMA)
        conn.execute("DELETE FROM meta WHERE key = 'taxonomy_hash'")   # re-map problems
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        return
    if tables and version < SCHEMA_VERSION:
        # Early-stage app: rebuild instead of migrating column by column.
        for t in tables:
            conn.execute(f'DROP TABLE IF EXISTS "{t}"')
    conn.executescript(SCHEMA)
    conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


@contextmanager
def connect():
    DB_PATH.parent.mkdir(exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        _migrate(conn)
        yield conn
        conn.commit()
    finally:
        conn.close()


def get_user(conn):
    """The single local user for now. Later: look up by login instead."""
    row = conn.execute("SELECT * FROM users ORDER BY id LIMIT 1").fetchone()
    if row is None:
        raise NoUserError("No user yet. Set your LeetCode username first.")
    return row


def get_setting(conn, user_id, key):
    row = conn.execute("SELECT value FROM settings WHERE user_id = ? AND key = ?", (user_id, key)).fetchone()
    return row[0] if row else None


def set_setting(conn, user_id, key, value):
    if value is None:
        conn.execute("DELETE FROM settings WHERE user_id = ? AND key = ?", (user_id, key))
    else:
        conn.execute("INSERT OR REPLACE INTO settings (user_id, key, value) VALUES (?, ?, ?)", (user_id, key, value))
