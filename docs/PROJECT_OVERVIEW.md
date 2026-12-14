# NextLeet: complete project description

A self-contained handoff for anyone (person or agent) taking over or extending
NextLeet. It covers the product, every feature, the architecture, data
sources, database, the rating and recommendation maths, the AI layer, the API,
the command line, setup, repository history and current status.

Companion documents:
- [`docs/APP_DESCRIPTION.md`](APP_DESCRIPTION.md): screen-by-screen UI
  description (every element, state and message).
- [`paper/coach_ratings_ieee.pdf`](../paper/coach_ratings_ieee.pdf): IEEE-format
  paper with the full mathematics and design rationale.
- [`README.md`](../README.md): quick start.

---

## 1. Product

### 1.1 Problem
Students learn DSA topics (often from YouTube) and then practise on LeetCode,
but have no principled way to pick the next problems: what they're weak at,
what fits their level, and what matters for interviews.

### 1.2 What NextLeet does
1. Connects to the user's LeetCode account (username, plus an optional session
   cookie for full data).
2. Asks which of **78 subtopics** (in 21 categories) the user has learned.
3. Computes a **rating per subtopic**, explained component by component.
4. **Recommends problems**: only from learned subtopics, near the user's level,
   focused on weak spots, interview-list problems ranked higher, with occasional
   revision and retry picks.
5. Suggests **subtopics to learn next** (prerequisites already known).
6. Optional **AI coach** (free OpenRouter models): understands plain-language
   requests and explains/orders recommendations. Everything works without it.

### 1.3 Users and scope
- **Single user per installation**, running locally (no accounts or login;
  the database is a local file).
- Interfaces: a **web app** (FastAPI + a React frontend in `frontend/`) and a
  **command line** with the same features.
- Designed for interview preparation; non-DSA problems (SQL, shell,
  concurrency) are excluded.

---

## 2. Feature list

**Account and data**
- Sign-up with LeetCode username and/or session cookie (the username is read
  from the cookie if given). The account is validated against LeetCode.
- First sync downloads all ~4,100 problems, interview lists and difficulty
  ratings (15-30 s, ten parallel requests), running in the background while the
  user picks topics.
- Auto-sync when the dashboard opens and the data is over 30 minutes old;
  manual "Sync with LeetCode" button.
- With the cookie: full solved list, list of attempted-but-unsolved problems
  (counted as give-ups), and per-problem submission histories (exact tries and
  dates), cached, up to 150 per sync. Expired cookies are detected and flagged
  with a dashboard banner.
- Without the cookie: per-tag solved counts, Easy/Medium/Hard totals, contest
  rating, last 20 accepted solutions and last 20 submissions (tries and
  give-ups inferred from these).

**Topics**
- Topic picker grouped by category, with "select all" per category, automatic
  prerequisite ticking/unticking, and problem counts. Editable later from
  Settings.
- "Learned something new?": free text ("watched a video on monotonic stacks")
  mapped to subtopics by the AI or by name/alias matching. It adds
  prerequisites and gives a 2-week recommendation boost.
- Learn-next queue (up to 5) with the number of interview problems each unlocks.

**Ratings and progress**
- Per-subtopic ratings with an expandable breakdown (volume, difficulty
  ladder, quality, climb, rust).
- Overall level, radar chart (top 8 subtopics by solves), progress line
  (overall level per active day).
- Recent activity (15 rows) with a per-solve "hint" checkbox that recomputes
  ratings immediately.
- Manual attempt logging (tries, hint, gave up) showing rating changes.

**Recommendations**
- Ranked list (8 picks) with reason, interview badges, subtopic tags,
  difficulty and rating, and a LeetCode link.
- Plain-language requests ("3 medium DP problems for interviews"), understood
  by the AI or a rule-based parser; the interpretation is shown.
- "Ask AI coach": AI orders and explains up to 6 picks (overview, "why", "focus").
- Per-pick actions: Solved / Gave up (LeetCode's record wins on conflict), "Edit
  subtopics" (⋯ menu, also in the sidebar list), and "Not interested" (hidden
  for 2 weeks, then it may return).
- Revision picks for subtopics idle for 30+ days, at most one revisit of an
  old solve, and give-ups skipped for 14 days then offered as "Retry".

**Settings**
- OpenRouter key (validated with OpenRouter before saving; removable).
- LeetCode cookie (validated, checked to belong to the account, triggers an
  import; removable).

---

## 3. Tech stack

| Layer | Technology |
|---|---|
| Language | Python 3.11 |
| Web server | FastAPI 0.166 + Uvicorn 0.56 (plain `def` endpoints run in a worker thread) |
| HTTP client | requests 2.33 |
| Database | SQLite (single file `data/coach.db`) |
| Frontend | React + TypeScript (Vite) in `frontend/`, shadcn/ui on Base UI, Tailwind CSS; built to `frontend/dist` and served by FastAPI. The older single page `static/index.html` remains as a fallback when the interface isn't built |
| AI | OpenRouter chat completions API (free models), raw HTTP via requests |
| Paper | LaTeX (IEEEtran, TikZ/pgfplots), built with Tectonic 0.17 or Overleaf |

Dependencies (`requirements.txt`): `requests`, `fastapi`, `uvicorn[standard]`.
About 3,300 lines in total.

---

## 4. Architecture

```
LeetCode GraphQL ─┐
NeetCode list ────┼─> collector.py ──> SQLite (db.py)
Contest ratings ──┘         │               │
                            v               v
                      catalog.py      skill_model.py (ratings, recomputed)
                 (taxonomy mapping,          │
                  interview importance)      v
                            └──────> recommender.py
                                            │
                     ai_coach.py ──> service.py <── main.py (CLI)
                     (optional)          │
                                    server.py (FastAPI) ──> frontend/dist (React)
```

**Principle:** numbers decide which problems are shown; the AI only
translates requests into filters and explains results, so it can never invent
a problem or subtopic, and the app works fully without it.

### 4.1 Modules

| File | Responsibility |
|---|---|
| `taxonomy.json` | 78 subtopics: id, name, category, prerequisites, aliases, matching rules; tag→gate map; always-known and excluded tags |
| `catalog.py` | Loads/validates the taxonomy; maps every problem to trained and required subtopics; computes interview importance, badges and tag shares; re-maps automatically when the taxonomy or the mapping version changes |
| `leetcode_api.py` | All external fetching: GraphQL queries, contest ratings, NeetCode list, study plans |
| `collector.py` | Sync logic: problems and lists; user profile; recent solves and failures; cookie-only imports; submission-history cache |
| `db.py` | Schema, migrations (schema version 4, upgrades keep data), connection helper, settings get/set |
| `skill_model.py` | The rating model (§7); recomputes all ratings from scratch |
| `recommender.py` | Eligibility, scoring, diversity, revision/revisit/retry, learn-next (§8) |
| `ai_coach.py` | OpenRouter calls: subtopic mapping, query parsing, pick explanations, key check |
| `service.py` | All user-facing actions, shared by the CLI and the server |
| `server.py` | FastAPI JSON API + serves the built React app |
| `main.py` | Command line (argparse) |
| `start.py` | One-command setup (packages, interface build) and launch |
| `frontend/` | The web UI (React, shadcn/ui, Tailwind) |
| `static/index.html` | Older single-page UI, used only when `frontend/dist` doesn't exist |

---

## 5. External data sources

| Source | Data | Notes |
|---|---|---|
| LeetCode GraphQL (`https://leetcode.com/graphql`) | Problem list (title, slug, number, difficulty, acceptance, likes, dislikes, paid-only, tags); user profile (per-tag solved counts, Easy/Medium/Hard totals, contest rating); recent accepted solutions; recent submissions (any status); study plans (Top Interview 150, LeetCode 75, Top 100 Liked, DP, binary search, graph theory) | Public, except: full solved list (`status: AC`), attempted-unsolved list (`status: TRIED`), per-problem submission history (`questionSubmissionList`) and `userStatus`, which need the session cookie. Max 100 problems per request, fetched 10 in parallel. |
| zerotrac `leetcode_problem_rating` (GitHub raw JSON) | Contest-derived difficulty ratings (~2,650 problems) | Used as problem difficulty where available |
| NeetCode `.problemSiteData.json` (GitHub raw, MIT) | NeetCode All (450), NeetCode 150, Blind 75 flags and patterns | Interview badges and weights |
| OpenRouter (`/api/v1/models`, `/api/v1/chat/completions`, `/api/v1/key`) | Free model list, completions, key validation | Optional |

---

## 6. Database (SQLite, `data/coach.db`)

Shared tables (one copy for all users):

| Table | Contents |
|---|---|
| `problems` | slug (key), frontend_id, title, difficulty, ac_rate, paid_only, likes, dislikes, rating, rating_source (`contest`/`estimated`), importance, badges (JSON), excluded |
| `problem_tags` | problem → LeetCode tag (slug, name) |
| `problem_lists` | problem → curated list and group |
| `problem_subtopics` | problem → subtopic, `matched` = 1 if trained (else only required) |
| `subtopic_tag_share` | fraction of each tag's problems that train each subtopic |
| `meta` | `taxonomy_hash` (triggers re-mapping) |

Per-user tables (every row has `user_id`, so multi-user support needs no schema change):

| Table | Contents |
|---|---|
| `users` | LeetCode username, tag_counts (JSON), onboarded flag |
| `known_subtopics` | subtopic, learned_at (0 = from sign-up; otherwise the time, used for the 2-week boost) |
| `subtopic_ratings` | rating, solved_count, last_practiced, breakdown (JSON), deviation (unused; from the Glicko experiment) |
| `attempts` | problem, solved, tries, used_hint, source, submission_id, attempted_at (0 = unknown) |
| `history_fetched` | problems whose submission history was already read |
| `hidden_problems` | "Not interested" problems; hidden for 14 days (`recommender.HIDE_DAYS`), then eligible again |

Shared table `subtopic_overrides` (problem, subtopic) holds the user's
corrections to the automatic problem→subtopic mapping. Schema version 5.
| `rating_history` | overall level per day |
| `settings` | key/value: `openrouter_key`, `leetcode_session`, `cookie_expired`, `profile` (E/M/H totals + contest rating), `last_synced` |

**Attempt sources:** `leetcode` (recent accepted, dated), `leetcode-full` (full
solved list; dated once its history is read), `leetcode-tried` (attempted but
never solved = give-up), `manual` (logged by the user), `marked` ("Already
solved"; no rating evidence beyond the count).

**Secrets:** the cookie and the OpenRouter key are stored in plain text in
this local file; `data/` is git-ignored. Switching the LeetCode account clears
all per-user tables, settings and the history cache.

---

## 7. Rating model (`skill_model.py`)

Recomputed from scratch after every change (sync, log, hint, mark solved,
topic change), so every change is exactly reversible.

```
rating_s = climb(1200 + V_s + D_s + Q_s) − rust_s
```

**Solved count n_s.** Exact (distinct solved problems training s) when the full
solved list is available. Otherwise `max(tracked, round(max_t count_t × share_{s,t}))`,
using LeetCode's per-tag counts and the tag shares (marked "estimated", ~).

**Volume** `V = 350 × (1 − e^(−n/20))`: 10 → +138, 20 → +221, 40 → +303, max +350.

**Difficulty ladder.** Band counts (e, m, h) are exact with the full list,
otherwise n_s is split by the user's overall E/M/H mix (never below tracked
counts). A harder solve counts toward easier bands:
```
c_E = min(1, (e+m+h)/5),  c_M = min(1, (m+h)/10),  c_H = min(1, h/20)
L   = 1100 + 150·c_E + 400·c_M + 450·c_H        (1100 → 1250 → 1650 → 2100)
D   = clip(0.75 × (L − 1500), −300, 450)
```
Examples: 1 Hard → L 1192; 10 Medium → 1650; 10 Hard → 1875; 20 Hard → 2100.

**Quality** (attempts with a signal: known tries, hint, or give-up):
scores y = 1.0 (1-2 tries), 0.9 (tries unknown), 0.8 (3-4), 0.65 (5+), 0.55
(hint), 0 (gave up / attempted never solved). With E_i the Elo expectation of
solving problem i at level `climb(1200+V+D)`:
`Q = clip(300 × mean(y_i − E_i), −150, 150) × m/(m+4)`.

**Climb:** x ≤ 1800 → x; 1800-2100 → 1800 + 0.75(x−1800); above 2100 →
2025 + 0.5(x−2100). Mirrors USCF K-factors 32/24/16.

**Rust:** `min(80, max(0, days_since_last_practice − 30))`, applied when read.

**Overall level:** mean of subtopic ratings weighted by `1 + n_s`.

**Problem difficulty:** contest rating if available, otherwise
`base(Easy 1250, Medium 1650, Hard 2100) + 8 × (70 − acceptance%)`. The 70%
pivot was chosen from data: on 2,656 contest-rated problems it reduced the mean
error from −114 to +46 (RMSE 245 → 221).

---

## 8. Recommendation (`recommender.py`)

**Taxonomy mapping (catalog.py).** Each problem has a *trained* set (subtopics
whose rules match: tags all/any/not, title regex, study-plan group, explicit
slugs) and a *required* set = trained ∪ {gate(tag) for each tag}. If nothing
specific matches, the gate subtopics count as trained.

**Eligibility.** Required ⊆ known (closure under prerequisites + always-known);
not excluded, not paid-only, not hidden; not solved (except revisits); no
give-up in the last 14 days.

**Score** for each candidate (unknown subtopic rating = overall − 150):
```
level  = mean rating of the problem's trained subtopics
gap    = overall − rating(weakest trained subtopic)
score  = 1/(1+e^(−gap/120))                     weakness
       × e^(−((b − (level+100))/220)^2)         fit: peaks 100 above level
       × (1 + 1.5 × importance)                 interview importance
       × (1.8 if a trained subtopic was learned in the last 14 days)
```

**Importance** = `min(3, Σ list weights + 0.8 × popularity)`. List weights:
NeetCode 150 1.0, Top Interview 150 1.0, LeetCode 75 0.8, Top 100 Liked 0.8,
Blind 75 +0.5, NeetCode All 0.3, DP/binary-search/graph study plans 0.3.
Popularity = `clip((log10(likes) − 2)/3, 0, 1) × likes/(likes+dislikes)`.

**List assembly (8 picks):** at most 2 per focus subtopic. Revision slots
(only when no filter is active, at most 2, placed last): one new problem from
the most neglected stale subtopic (practised before, idle for 30+ days, not
learned recently; fewest solves first), and at most one revisit of a problem
solved 60+ days ago. Old give-ups return with a "Retry" prefix.

**Filters** (plain-language requests): subtopics, difficulties, interview-only,
count. Explicitly requested subtopics that aren't learned are allowed, with a note.

**Learn next:** subtopics not known whose prerequisites are all known
(excluding "rare advanced"), in roadmap order, up to 5, each with its count of
interview problems.

---

## 9. AI layer (`ai_coach.py`)

- **Provider:** OpenRouter, free models only. The live model list is fetched
  (cached for 1 h); preferred models are tried first (Gemma 4 31B, Nemotron
  3.5 Super, Muse Ember…), and up to 3 are passed for automatic fallback.
  `OPENROUTER_MODEL` can force one model.
- **Key:** saved in Settings (validated via `/api/v1/key`), or the
  `OPENROUTER_API_KEY` environment variable as a fallback.
- **Calls** (all with JSON-schema structured output where the model supports it,
  plus robust JSON extraction):
  1. `map_subtopics`: free text → subtopic ids (enum-constrained)
  2. `parse_query`: request → {subtopics, difficulties, interview_only, count}
  3. `explain_picks`: order the picks and write an overview, "why" and "focus" (no spoilers)
- **Fallbacks:** any AI failure (no key, rate limit, bad JSON, network)
  degrades to rule-based matching or plain recommendations, with a note to the user.
- Invented ids from the model are discarded.

---

## 10. Server API (`server.py`)

| Method & path | Purpose |
|---|---|
| `GET /` | The web app (`frontend/dist`, or the older page if not built) |
| `GET /api/status` | username, onboarded, synced, ai, cookie, cookie_expired, last_synced |
| `POST /api/init` `{username, cookie}` | Sign up / switch account |
| `POST /api/sync` | Sync now |
| `GET /api/topics` / `POST /api/topics {known}` | Topic catalogue / save known topics |
| `POST /api/learned {text \| ids}` | Mark learned (AI or text matching) |
| `GET /api/learn-next` | Learn-next list |
| `GET /api/stats` | Overall, subtopic ratings with breakdowns, history, recently learned, recent attempts |
| `GET /api/recommend?subtopic=&n=` | Recommendations for one subtopic |
| `GET /api/ask?q=&n=` | Recommendations from a plain-language request |
| `GET /api/coach?q=&n=` | AI-ordered, explained recommendations |
| `POST /api/log {problem, tries, hint, failed}` | Log attempt (returns rating changes) |
| `GET /api/attempts` | Every attempted problem (latest attempt each) with difficulty, badges, subtopics |
| `POST /api/mark {problem, action}` | `solved` or `hide` |
| `POST /api/resolve {problem, outcome}` | `solved` or `gave_up` for a pick. LeetCode wins: reads your recent submissions (two requests, plus the problem's own history with a cookie) and records what LeetCode shows, even if it contradicts the button (`overridden`); only when LeetCode has nothing is it recorded as pressed. Returns rating changes |
| `POST /api/problem/subtopics {problem, subtopics}` | Correct the subtopics a problem trains (stored in `subtopic_overrides`, re-applied on every re-map); empty list resets. Returns rating changes |
| `DELETE /api/user` | Delete the account and all its data (catalogue stays) |
| `POST /api/attempts/{id}/hint {used}` | Hint toggle (returns rating changes) |
| `POST /api/settings/openrouter {value}` | Save/remove AI key |
| `POST /api/settings/leetcode {value}` | Save/remove cookie (save also syncs) |

Errors map to HTTP 400 (bad input), 409 (no user), 502 (LeetCode unreachable or
error) and 503 (AI unavailable), each with a user-readable `detail`. Field
details are in `docs/APP_DESCRIPTION.md` §10.

---

## 11. Command line (`python main.py …`)

`init <username>` · `sync [--refresh]` · `topics [--set id1,id2]` ·
`learned "<text>"` · `next` · `stats` · `recommend [--topic T] [-n N]` ·
`ask "<request>"` · `log <problem> [--tries N] [--hint] [--failed]` ·
`hint <problem> [--undo]` · `solved <problem>` · `hide <problem>` ·
`coach [--topic T]` · `set-key` · `set-cookie` (hidden input) ·
`serve [--port 8000]`

---

## 12. Setup and running

```powershell
git clone https://github.com/AryanMeshram059/nextleet.git
cd nextleet
python start.py             # installs, builds the interface, opens http://127.0.0.1:8000
```
Manual route: `pip install -r requirements.txt`, `npm install && npm run build`
in `frontend/`, then `python main.py serve`. `python start.py --dev` runs the
interface with hot reload on port 5173.
The first run shows sign-up. Data lives in `data/coach.db` (git-ignored).
Editing `taxonomy.json` triggers an automatic re-map on the next start.

---

## 13. Repository and history

- **GitHub:** `AryanMeshram059/nextleet` (private).
- **Branches:**
  - `main`: current product (count-first model with ladder and climb).
  - `feature/count-model-v2`: the branch merged into `main`.
  - `feature/glicko-ratings`: archived experiment: Bayesian Glicko ratings
    (rating ± deviation, hints as an additive advantage, provisional flags). Not
    adopted: ratings were compressed toward the user's typical difficulty
    (2084-2230 vs 986-1947 on a test profile) and most subtopics stayed
    provisional without dated history; the user preferred the count-first
    model. Its data improvements were carried over to `main`.
- **Evolution:** an initial Elo-style tag model → subtopic taxonomy with
  gating and interview weighting → count-first explainable model → Glicko
  experiment (paper-driven, based on Glickman's *A Comprehensive Guide to Chess
  Ratings*) → count-first model with difficulty ladder, climb and full attempt
  tracking.
- **Conventions:** commit messages carry no AI/co-author attribution; text files
  use LF line endings (`.gitattributes`); never commit `data/`.

---

## 14. Status, limitations and next steps

**Verified:** the full flow end to end on public profiles and the owner's real
account (cookie import of 331 solved and 33 attempted-unsolved problems, plus
submission histories).

**Limitations**
- Single user; local only; secrets stored in plain text locally.
- Without the cookie, counts and E/M/H splits are estimates; tries come from
  only the last 20 submissions.
- Large accounts need several syncs for all histories (150 per sync).
- The ladder uses LeetCode's coarse difficulty labels; hints are known only
  when the user ticks them.
- Title-based subtopic rules can misassign problems (fixable with explicit
  `slugs` in the taxonomy).
- New contest problems may have no tags until LeetCode adds them (`sync --refresh`).
- The constants (ladder thresholds, climb, outcome scores, fit width) were set by
  hand, not fitted.
- UI gaps: no view for hidden or "already solved" problems, no account
  switching after sign-up, no full re-download button.

**Possible next steps**
- Fit model constants from logged attempts; calibration plots of predicted vs.
  actual solves.
- Multi-user support (the schema already carries `user_id`).
- A new UI design (see `docs/APP_DESCRIPTION.md`).
- Revisit Glicko or bandit exploration once enough dated attempt data exists
  (RL is deliberately deferred).
