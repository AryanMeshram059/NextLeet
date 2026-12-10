# LeetCode Coach

A personal DSA coach. You tell it which subtopics you've learned; it rates you
in each one (like chess ratings) and recommends LeetCode problems that are a
little harder than your level, only from subtopics you know, with classic
interview problems ranked higher. An optional AI coach (free models on
OpenRouter) explains the picks.

## Setup

```powershell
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

Each subtopic has a **Glicko rating**, as in chess: a rating and a deviation
(`2150 ± 90`). Every attempt is a "game" against the problem, whose difficulty
is a fixed anchor. Click a subtopic on the dashboard to see how it was built.

- **Start:** your profile level (Easy/Medium/Hard mix and contest rating), ± 350.
- **Each attempt** moves the rating; a lot while it's uncertain, little once
  it's well measured. Scores: clean solve 1, 2-3 tries 0.75, 4+ tries 0.5,
  tries unknown 0.9, gave up 0 (a problem attempted but never solved counts as
  a give-up). A hint counts like the white pieces' advantage: +150 to your
  strength for that attempt, so a hinted solve proves less.
- **Volume:** solved counts shrink the ± a lot. Without the cookie, LeetCode's
  per-tag counts become estimated solves at your typical difficulty, so the
  rating levels off about 250 above it (more volume = more certainty).
- **Time:** the ± grows with inactivity (50 -> 350 in about two years); the
  rating itself doesn't drop. Subtopics with ± over 150 are **provisional**.
- **Tries:** read from LeetCode automatically (exactly, for every problem, with
  the cookie: histories are read once and cached, 150 per sync). Tick **hint**
  on a solve in Recent activity if you needed help.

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
   - Weakness: your weakest subtopic in the problem, on the conservative
     rating (rating - deviation), so unproven subtopics count as weak.
   - Fit: peaks where your predicted chance of a clean solve is 60%.
   - Problems you gave up on in the last 14 days are skipped; older ones come
     back labelled "Retry".
   - Interview importance: NeetCode 150, Blind 75, LeetCode's Top Interview 150,
     LeetCode 75, Top 100 Liked, the DP / binary search / graph study plans,
     plus likes on LeetCode.
   - Just learned: subtopics you marked learned in the last 2 weeks get a boost.
4. **Learn next** suggests subtopics whose prerequisites you already know, in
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
| `collector.py` | Sync: problems, lists, your counts, recent and full solves |
| `skill_model.py` | Elo-style rating per subtopic, with decay |
| `recommender.py` | The rules above, plus the learn-next queue |
| `ai_coach.py` | OpenRouter: topic matching from free text, pick explanations |
| `service.py` | Shared actions for the CLI and the web server |
| `server.py`, `static/index.html` | FastAPI backend and dashboard |

## Known limits

- The cookie features (full solved list, exact tries) use LeetCode's login-only
  queries and are untested against a real cookie; everything else was tested
  end to end. Without the cookie, tries come from your last ~20 submissions.
- Plain-language requests use the AI coach when a key is set; without one,
  simple matching understands difficulty words, a number, "interview" and topic names.
- New contest problems sometimes have no tags yet, so they match no subtopic
  until LeetCode tags them and you run `sync --refresh`.
- Title rules are heuristics: a problem can occasionally land in a neighbouring
  subtopic. Fix it in `taxonomy.json` with a `slugs` entry.
