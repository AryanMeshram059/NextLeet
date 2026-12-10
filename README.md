# NextLeet

A personal DSA coach for LeetCode. You tell it which subtopics you've learned;
it rates you in each one and recommends problems that are a little harder than
your level, only from subtopics you know, with classic interview problems
ranked higher. An optional AI coach (free models on OpenRouter) understands
plain-language requests and explains the picks.

## Project status

**Working now (on `main`):**
- 78-subtopic taxonomy with prerequisites; problems are recommended only when
  you know every subtopic they require.
- Count-first skill model: solved volume + difficulty ladder (harder problems
  need more solves) + attempt quality, with a climb factor that makes high
  ratings harder to earn. Every rating explains itself on the dashboard.
- Interview weighting from NeetCode 150, Blind 75, Top Interview 150,
  LeetCode 75, Top 100 Liked, study plans and likes.
- Sign-up with username + cookie; full solved list, attempted-but-unsolved
  problems (as give-ups) and exact tries per problem, verified on a real
  account (331 solved, 33 unsolved). Auto-sync every 30 minutes.
- Revision picks, retries for old give-ups, hint ticks, "already solved" /
  "not interested", learn-next queue, plain-language requests (with or
  without AI), web dashboard and command line.
- IEEE-format paper describing the maths: [`paper/`](paper/).

**Explored and set aside:** a Bayesian Glicko model (rating ± deviation) on
branch `feature/glicko-ratings`. It compressed ratings toward your typical
difficulty and left most subtopics "provisional" without dated history, so the
count-first model was kept; the paper explains the comparison.

**Possible next steps:** fit the ladder/climb constants from logged attempts,
calibration plots of predicted vs. actual solves, multi-user support, and (once
enough data exists) bandit-style exploration.

## Setup

```powershell
git clone https://github.com/AryanMeshram059/nextleet.git
cd nextleet
pip install -r requirements.txt
python main.py serve
```

Open http://127.0.0.1:8000:

1. Enter your LeetCode username and (recommended) your `LEETCODE_SESSION` cookie.
   With the cookie the app sees every problem you've solved and the exact tries
   on each; without it LeetCode only shares your last ~20 solves.
2. Tick the subtopics you've learned. LeetCode data downloads in the background
   while you pick (15-30 seconds, once).
3. Start practising. The dashboard re-syncs by itself when the data is more than
   30 minutes old.

Optional, in **Settings**: your **OpenRouter key** (free at
https://openrouter.ai/keys) turns on the AI coach. You can also add, update or
remove the cookie there. LeetCode cookies stop working when you log out of
LeetCode or after a while; the dashboard shows a banner when that happens.

Both are stored only in the local database (`data/coach.db`), in plain text.
The cookie works like your LeetCode login, so remove it if you share this computer.

## How ratings work

Each subtopic's rating is recomputed from your data (click a subtopic on the
dashboard to see its parts):

    rating = climb(1200 + volume + difficulty + quality) - rust

- **volume** (largest part): how many problems you've solved in it. 10 -> +138,
  20 -> +221, 40 -> +303, max +350. Exact with the cookie; otherwise estimated
  from LeetCode's per-tag counts (marked `~`).
- **difficulty ladder**: harder problems need more solves to count. Full credit
  for a band takes 5 Easy, 10 Medium or 20 Hard solves (partial credit in
  between; a harder solve also counts toward every easier band). Your level
  climbs 1100 -> 1250 (Easy) -> 1650 (Medium) -> 2100 (Hard), worth -300..+450.
  Band counts are exact with the cookie, otherwise split like your overall mix.
- **quality**: tries, hints and give-ups on attempts the app tracked (at most
  +/-150). 1-2 tries = clean (1.0), 3-4 = 0.8, 5+ = 0.65, hint = 0.55, gave
  up = 0. A problem attempted but never solved counts as a give-up.
- **climb**: higher ratings are harder to earn: points above 1800 count 3/4,
  above 2100 they count 1/2 (like chess K-factors 32 -> 24 -> 16).
- **rust**: only after 30 days without practice, at most -80.

Tries are read from LeetCode automatically (with the cookie, from each
problem's full submission history, read once and cached, 150 per sync). Tick
**hint** on a solve in Recent activity if you needed help.

Problem difficulty: contest rating where one exists, otherwise
`base(Easy 1250 / Medium 1650 / Hard 2100) + 8 x (70 - acceptance %)`.

## How recommendations work (no AI)

1. **Only what you know.** Every problem requires a set of subtopics: what it
   trains, plus the "gate" subtopic of each LeetCode tag (e.g. a problem tagged
   Dynamic Programming needs *1-D DP basics*). It's recommended only if you
   know all of them.
2. **Never solved problems**, except rare revision picks: at most 2 per list, only for
   subtopics you've practised before but not in 30+ days. Usually a *new*
   problem from that subtopic, and at most one problem you solved 60+ days ago.
3. **Score** = weakness x difficulty fit x interview importance x just-learned bonus.
   - Weakness: your weakest subtopic in the problem vs. your average.
   - Fit: peaks about 100 points above your level in that subtopic.
   - Interview importance: NeetCode 150, Blind 75, LeetCode's Top Interview 150,
     LeetCode 75, Top 100 Liked, the DP / binary search / graph study plans,
     plus likes on LeetCode.
   - Just learned: subtopics you marked learned in the last 2 weeks get a boost.
4. **Give-ups**: problems you gave up on are skipped for 14 days, then come
   back labelled "Retry".
5. **Learn next** suggests subtopics whose prerequisites you already know, in
   roadmap order, with how many interview problems each unlocks.

## Subtopics: `taxonomy.json`

All 78 subtopics live in one editable file. Each has a category, prerequisites,
aliases (for matching what you type), and rules for which problems belong to it:

- `any` / `tags` / `not`: LeetCode tags
- `title`: a regex on the problem title
- `lists`: a study-plan group, e.g. `"dynamic-programming:Knapsack"`
- `slugs`: specific problems

`gates` maps every LeetCode tag to the subtopic it requires. Edit the file and
restart: problems are re-mapped automatically.

## Command line

```powershell
python main.py init <username>
python main.py sync
python main.py topics                      # list ([x] = known)
python main.py topics --set hashing,two-pointers,stack
python main.py learned "dijkstra"          # adds prerequisites too
python main.py next                        # learn-next queue
python main.py recommend                   # or --topic "sliding window"
python main.py ask "3 medium dp problems for interviews"
python main.py hint 739                    # you used a hint on a synced solve
python main.py log 739 --tries 2           # also --hint, --failed
python main.py solved 76                   # already solved
python main.py hide 2537                   # never show again
python main.py coach                       # AI-ordered picks (OpenRouter key)
python main.py set-key / set-cookie        # hidden input
```

## Files

| File | Role |
|---|---|
| `taxonomy.json` | Subtopics, prerequisites, problem-matching rules, tag gates |
| `catalog.py` | Loads the taxonomy; maps problems to subtopics; interview importance |
| `leetcode_api.py` | LeetCode GraphQL, NeetCode list, study plans |
| `collector.py` | Sync: problems, lists, your counts, solves, give-ups, submission histories |
| `skill_model.py` | Count-first rating per subtopic: volume, ladder, quality, climb, rust |
| `paper/` | IEEE-format paper on the rating and recommendation maths |
| `recommender.py` | The rules above, plus the learn-next queue |
| `ai_coach.py` | OpenRouter: topic matching from free text, pick explanations |
| `service.py` | Shared actions for the CLI and the web server |
| `server.py`, `static/index.html` | FastAPI backend and dashboard |

## Known limits

- Without the cookie, solved counts per subtopic are estimates and tries come
  only from your last ~20 submissions. With it, submission histories for a
  large solved list arrive over a few syncs (150 per sync).
- LeetCode cookies expire; the dashboard asks for a new one when that happens.
- Plain-language requests use the AI coach when a key is set; without one,
  simple matching understands difficulty words, a number, "interview" and topic names.
- New contest problems sometimes have no tags yet, so they match no subtopic
  until LeetCode tags them and you run `sync --refresh`.
- Title rules are heuristics: a problem can occasionally land in a neighbouring
  subtopic. Fix it in `taxonomy.json` with a `slugs` entry.
