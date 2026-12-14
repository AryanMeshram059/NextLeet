# NextLeet: complete app description (for UI design)

This document describes **everything the app contains and does**, screen by
screen: every element, input, button, piece of dynamic data, state and
message. It deliberately says nothing about visual design (colours, fonts,
layout style); that is for the designer to decide. Where the current app has a
particular arrangement, it is mentioned only so nothing is missed, not as a
requirement.

---

## 1. What the app is

NextLeet is a personal coach for practising data structures and algorithms on
LeetCode. A student learns topics (often from YouTube videos) and then doesn't
know which LeetCode problems to practise. NextLeet:

1. Connects to the student's LeetCode account and reads what they have solved,
   what they attempted and gave up on, and how many tries each problem took.
2. Asks which **subtopics** they have learned (78 subtopics, e.g. "Monotonic
   stack", "Dijkstra's algorithm", "0/1 knapsack").
3. Gives the student a **rating in every subtopic** they know, with an
   explanation of how each rating was calculated.
4. **Recommends problems** to solve next: only from subtopics they know,
   slightly harder than their level, focused on weak spots, with classic
   interview problems (NeetCode 150, Blind 75, etc.) ranked higher.
5. Suggests **what to learn next** (subtopics whose prerequisites they already
   know).
6. Optionally uses an **AI coach** (free models via OpenRouter) to understand
   plain-language requests and explain the recommended problems.

**Platform and scope today**
- A web app that runs locally on the student's computer (opened in a browser at
  a localhost address). There is also a command-line version (see §11).
- **Single user**: one LeetCode account per installation. No login screen and
  no passwords; the app is private to the computer it runs on.
- Desktop browser first; the current page also reflows to one column on narrow
  screens.
- Light and dark mode are both supported (follows the system setting).

---

## 2. Key concepts and vocabulary (as shown to the user)

| Term | Meaning |
|---|---|
| **Subtopic** | A specific skill, e.g. "Sliding window (variable size)". 78 in total. |
| **Category** | A group of subtopics, e.g. "Graphs" or "2-D DP". 21 in total (see §12). |
| **Known / learned subtopics** | The subtopics the student says they have studied. Only these produce recommendations. |
| **Prerequisites** | Subtopics needed before another (e.g. Dijkstra needs Graph BFS and Heaps). Choosing a subtopic automatically adds its prerequisites. |
| **Always known** | "Arrays & strings fundamentals" and "Basic math" are always included and can't be unticked. |
| **Rating** | A number per subtopic (roughly 800-2100+; higher = stronger), built from how many problems were solved, how hard they were, attempt quality, a climb adjustment and inactivity. |
| **Overall level** | One number summarising all subtopic ratings (weighted by how much was solved in each). |
| **Difficulty ladder** | Part of a rating: harder problems need more solves to count (full credit at 5 Easy, 10 Medium, 20 Hard solves). |
| **Climb** | Part of a rating: points above 1800 count 3/4 and above 2100 count 1/2, so high ratings are harder to earn. |
| **Rust** | Small rating reduction after 30+ days without practising a subtopic (max 80 points). |
| **Estimated (~)** | A solved count guessed from LeetCode's per-tag totals because the full solved list isn't available. Shown with a "~". |
| **Tries** | Number of submissions until accepted. 1-2 tries count as a clean solve. |
| **Hint** | The student can mark that they needed a hint/editorial for a solve; this lowers the rating slightly. |
| **Give-up** | A problem attempted but never solved. Lowers the rating; such problems are hidden for 14 days, then offered again as a **Retry**. |
| **Interview badges** | Labels on problems that appear in curated interview lists: NeetCode 150, Blind 75, Top Interview 150, LeetCode 75, Top 100 Liked. |
| **Revision pick** | An occasional recommendation for a subtopic not practised in 30+ days (a new problem from it). |
| **Revisit pick** | At most one problem solved 60+ days ago, re-suggested for a rusty subtopic. |
| **Learn next** | Suggested subtopics to study next, whose prerequisites are already known. |
| **Sync** | Fetching the latest data from LeetCode. Happens automatically; can also be triggered by hand. |
| **LeetCode cookie** | The `LEETCODE_SESSION` browser cookie. Optional but recommended: it lets the app see the full solved list, unsolved attempts and exact tries. It acts like a login, so it is sensitive. |
| **OpenRouter key** | Optional API key that turns on the AI coach features. |

---

## 3. App structure and navigation

The app is a **single page** that switches between **views**. There is no URL
routing today; every view is reached through app state or buttons.

### 3.1 Views

1. **Sign-up** (first run only)
2. **Topic picker**: used in two modes, *onboarding* (first run) and *edit*
   (from Settings)
3. **Dashboard**: the main screen, with several panels (§6)
4. **Settings**

Plus two pieces that sit outside the views:
- **Global header**: always visible (§4)
- **Expired-cookie banner**: shown above the dashboard when needed (§7)

### 3.2 Which view is shown

On every page load the app asks the server for the current status and decides:

| Condition | View shown |
|---|---|
| No account yet | Sign-up |
| Account exists, topics not picked yet | Topic picker (onboarding mode) |
| Account exists and onboarded | Dashboard |

Transitions:
- Sign-up → (Next) → Topic picker (onboarding). LeetCode data starts
  downloading in the background at this moment.
- Topic picker (onboarding) → (Start practising) → Dashboard.
- Dashboard → (Settings button) → Settings.
- Settings → (Edit the topics I know) → Topic picker (edit mode).
- Topic picker (edit) → (Save topics) → Dashboard; (Cancel) → Settings.
- Settings → (Close settings) → Dashboard (data reloads).
- Expired-cookie banner → (Update cookie) → Settings, with focus on the cookie field.

---

## 4. Global header (all views)

| Element | Content / behaviour |
|---|---|
| App name | Currently "LeetCode Coach" in the page; the project name is **NextLeet**. |
| Username | The connected LeetCode username (hidden before sign-up). |
| Sync status | Text, one of: "Syncing…", "Synced just now", "Synced N min ago", "Synced today / yesterday / N days ago", or "Sync failed" (with the error available on hover). Hidden before sign-up. |
| AI status pill | "AI coach on" or "AI off". When off, a tooltip/hint explains that an OpenRouter key can be added in Settings. |
| Settings button | Opens Settings. Hidden before sign-up. |
| Sync with LeetCode button | Runs a sync now (button shows a busy state "Syncing…" while it runs), then refreshes all dashboard data. Hidden before sign-up. |

---

## 5. Onboarding

### 5.1 Sign-up view

**Purpose:** connect the LeetCode account.

**Heading:** "Welcome! Connect your LeetCode account"
**Sub-text:** "Your problems download in the background (15-30 seconds) while
you pick the topics you know."

**Fields**
1. **LeetCode username** (text, placeholder "e.g. your_handle")
2. **LeetCode cookie (recommended)** (password-style field, placeholder
   "LEETCODE_SESSION value (optional)")

**Help text under the fields** (explains the cookie):
- With the cookie the app sees every solved problem and the exact number of
  tries on each, so ratings are much more accurate. Without it LeetCode only
  shares the last ~20 solves.
- How to get it: open leetcode.com while logged in → DevTools (F12) →
  Application → Cookies → copy `LEETCODE_SESSION`.
- It works like a login; it is stored only in the app's local database and
  sent only to leetcode.com.
- If the cookie is pasted, the username can be left empty (it is read from the
  cookie).

**Button:** "Next" (busy state "Checking…"). Enter in the username field also submits.

**Validation and messages** (shown inline under the form; cleared when the user types):
- Both empty → "Enter your LeetCode username, or paste your cookie."
- Unknown username → "LeetCode user '<name>' not found. Check the spelling."
- Bad/expired cookie → "LeetCode didn't accept that cookie. Copy it again while logged in to leetcode.com."
- Cookie belongs to another account → "That cookie belongs to '<owner>', not '<username>'."
- No internet / LeetCode down → "Couldn't reach LeetCode. Check your internet connection and try again."

On success: the account is created, the first sync starts in the background,
and the Topic picker opens.

### 5.2 Topic picker view

**Purpose:** choose the subtopics the student has learned.

| Mode | Heading | Primary button | Extra |
|---|---|---|---|
| Onboarding | "Which topics have you learned?" | "Start practising" | — |
| Edit (from Settings) | "Edit the topics you know" | "Save topics" | "Cancel" button (back to Settings) |

**Explanation text:** "Tick every subtopic you've studied. You'll only get
problems from these. Prerequisites are ticked automatically. Arrays/strings and
basic math are always included."

**Content:** one group per **category** (21 groups, in roadmap order, §12).
Each group shows:
- Category name
- An **"All"** toggle: ticks every subtopic in the group, or unticks all if
  they are already all ticked
- One row per **subtopic**: checkbox, subtopic name, and the **number of
  problems** in that subtopic (blank until the problem list has downloaded)

**Behaviour**
- Ticking a subtopic also ticks all its prerequisites, recursively (e.g.
  ticking "Monotonic deque" also ticks "Sliding window (variable size)", "Hash
  maps & sets", "Stack & queue basics" and "Monotonic stack").
- Unticking a subtopic also unticks everything that depends on it.
- "Arrays & strings fundamentals" and "Basic math" are always ticked and
  disabled.
- A live counter: "N selected".
- During onboarding, the first LeetCode download runs while the user picks:
  status text "Downloading LeetCode problems in the background…", then
  "Download finished." (problem counts then fill in). If the user presses Start
  before it finishes: "Almost done downloading from LeetCode…" and the app waits.

**Bottom action bar** (stays reachable while scrolling the long list): primary
button, Cancel (edit mode only), selected counter, status/error message.

**Validation:** nothing ticked (besides the always-known two) → "Tick at least
one topic you've learned."

**On save:** prerequisites are added server-side too; ratings are computed; the
Dashboard opens.

---

## 6. Dashboard

The main screen. It is made of **seven panels**, listed below in their current
order (the expired-cookie banner of §7 can appear above them). All panels refresh after any action that changes data (sync, log,
learned, hint, mark solved, settings close).

### 6.1 Overall level

- **Big number:** overall level (e.g. "1525").
- **Sub-line:** "N subtopics known · M solved problems tracked".
- **Recently learned chips** (only if any): label "Recently learned:" followed
  by one chip per subtopic marked learned in the last 14 days.

### 6.2 Learned something new? + Learn next

**Part A: add a learned subtopic**
- Text input, placeholder "e.g. dijkstra, or 'video on monotonic stacks'"
  (free text; Enter submits)
- Button "Add" (busy "Adding…")
- Understanding: with the AI coach on, the AI maps the text to subtopics; without
  it, the app matches names and aliases in the text.
- Success message: "Added <subtopic(s)>." plus " (matched by AI)" when the AI
  matched it, plus "Also added prerequisites: <list>." when prerequisites were
  added automatically.
- Errors: empty → "Type what you learned first."; no match → "Couldn't match
  '<text>' to a subtopic. Try a name like 'Dijkstra' or 'Sliding window'."
- Effect: the subtopic becomes known, and its problems get a **2-week boost**
  in recommendations.

**Part B: "Learn next" list** (up to 5 items). Each item shows:
- Subtopic name
- Secondary line: category, and "· N interview problems" (how many
  interview-list problems it unlocks), e.g. "Advanced Graphs · 2 interview problems"
- Button "I learned this": marks it learned (same effect as Part A), message
  "Added <name>. Its problems are boosted for 2 weeks."
- Empty state: "You know every subtopic. Impressive!"

### 6.3 Log an attempt

For recording an attempt by hand (most attempts are synced automatically; this
is mainly for give-ups or extra detail).
- Input: problem number or title (placeholder "Problem number or title, e.g. 739")
- **Tries**: number field (optional, at least 1)
- Checkbox **"Needed a hint"**
- Checkbox **"Gave up"**
- Button "Log" (busy "Logging…")
- Success: "Logged <problem title>." followed by a list of rating changes, one
  line per affected subtopic: "<Subtopic>: <before> → <after> (+/-N)", with the
  change marked as an increase or a decrease.
- Errors: empty → "Enter a problem number or title first."; bad tries → "Tries
  must be a whole number of 1 or more."; unknown problem → "Problem '<x>' not
  found. Use its number, slug or exact title."
- After success the form resets.

### 6.4 What to solve next (recommendations)

**Controls**
- Text input: "Ask in plain words, e.g. 3 medium DP problems for interviews"
  (empty = normal recommendations; Enter = Recommend)
- Button **"Recommend"** (busy "Loading…")
- Button **"Ask AI coach"** (busy "Thinking…"). Disabled when AI is off, with
  the hint "Add your OpenRouter key in Settings to use the AI coach".

**"Understood" line** (shown only when the user typed a request): how the
request was interpreted, e.g. "Understood (by AI): Medium · 1-D DP basics ·
interview lists only · 3 problems." It can also say "You haven't marked
<subtopic> as learned; showing them anyway." and may carry an AI error note in
brackets. Requests understand: difficulty (Easy/Medium/Hard), subtopics, "for
interviews / FAANG / NeetCode" (interview lists only), and a count.

**AI overview box** (only after "Ask AI coach" succeeds): a 2-sentence summary
of what the set of problems trains.

**Status line:** loading/success/error messages, e.g. "The AI coach is
ordering and explaining your picks…", "<title>: marked solved, it won't be
suggested again.", or "<AI error>. Showing plain recommendations."

**Problem cards** (usually 8; 6 when the AI coach is used). Each card shows:
1. **Position number** (1, 2, 3…)
2. **Problem number and title**, linking to the problem on leetcode.com (opens a new tab)
3. **Difficulty and rating**, e.g. "Medium · 1637" (difficulty is Easy/Medium/Hard)
4. **Reason** (one line), one of:
   - "You just learned <subtopic>"
   - "<Subtopic> is a weak spot (<rating> vs your <overall> average)"
   - "Good stretch in <subtopic> (<rating>)"
   - "<Subtopic> is new for you: a gentle first try"
   - "Revision: you haven't practised <subtopic> in N days" (or "recently")
   - "Revisit: you solved this N days ago; <subtopic> is getting rusty"
   - Prefix "Retry: you attempted this before without solving it." (for old give-ups)
   - With the AI coach: the AI's own "why" sentence replaces the reason.
5. **Kind tag** (when applicable): "Just learned", "Revision", or "Revisit
   (solved before)"
6. **Interview badges** (0-5): NeetCode 150, Blind 75, Top Interview 150,
   LeetCode 75, Top 100 Liked
7. **Subtopic tags** (up to 3): the subtopics the problem trains
8. **"Focus:" line** (AI coach only): the key idea to watch for, without spoilers
9. **Actions:**
   - "Solved" / "Gave up": recorded using LeetCode's own record of the problem
     when it has one (if LeetCode disagrees with the button, LeetCode wins and
     the toast says so); otherwise recorded as pressed
   - "Not interested": hides the problem for 2 weeks (`HIDE_DAYS`), then it may be suggested again
   - "⋯" menu: "Edit subtopics" opens a side sheet to correct which subtopics
     the problem trains (also in the sidebar's problem list); ratings are
     recalculated, and the correction survives re-mapping

Revision and Revisit cards are **visually distinguishable** from normal
picks and always appear **at the end** of the list (at most 2 per list).

**Footnote:** "Badges show interview lists (NeetCode 150, Blind 75, Top
Interview 150…). Dashed cards are occasional revision picks." (The second
sentence refers to the current styling of revision cards.)

**Empty state:** "No matching problems. Mark more topics as learned in
Settings, or try another subtopic."

### 6.5 Subtopic strengths

- Note: "Click a subtopic to see how its rating is calculated."
- **Radar chart** of the 8 subtopics with the most solves (labels shortened).
  Needs at least 3 rated subtopics.
- **List of all known subtopics**, sorted by rating (highest first). Each row:
  - Subtopic name (full name on hover, with its category)
  - Optional **"rusty -N"** tag
  - A **bar** proportional to the rating, visually flagged when the subtopic
    is clearly below the overall level (weak)
  - The **rating number**
  - **Expandable breakdown** (click the row), e.g.:
    "1200 base · +272 for 30 solved · +281 difficulty ladder (Easy 1/5, Medium
    19/10, Hard 10/20 → level 1875) · +68 from 11 tracked attempts
    (tries/hints/give-ups) · -5 climb (points above 1800 count 3/4, above 2100
    1/2) · -2 rust"
    plus, if counts are estimated, "(~ = estimated from LeetCode's per-tag
    counts; add your cookie for exact numbers)".
- The list scrolls inside the panel (it can be 50+ rows).
- Empty state: "No ratings yet."

### 6.6 Progress

- **Line chart** of the overall level over time, one point per day on which
  the user synced or logged.
- Empty-state note (fewer than 2 points): "The progress line grows by one point
  per day you sync or log."

### 6.7 Recent activity

- Note: "Synced from LeetCode automatically, tries included. Tick hint on
  anything you needed help with."
- List of the **15 most recent attempts**. Each row:
  - Problem title, linking to leetcode.com
  - Status: "Solved", "Solved in N try/tries", ", with hint", or **"Gave up"**
    (give-ups visually distinguishable)
  - Relative date: "today", "yesterday", "N days ago"
  - For solved rows: a **"hint" checkbox**. Ticking/unticking it recomputes the
    ratings immediately; message e.g. "<title>: marked as solved with a hint.
    <Subtopic> 1869→1862" or "<title>: hint removed. …". On error the box
    reverts.
- Empty state: "Nothing yet."

---

## 7. Expired-cookie banner

Shown above the dashboard panels when the saved LeetCode cookie no longer works
(detected during sync).
- Text: "Your LeetCode cookie has expired (this happens when you log out of
  LeetCode, or after a while). Paste a fresh one to keep your full solved list
  and exact tries up to date."
- Button: "Update cookie" → opens Settings and focuses the cookie field.
- Disappears after a valid cookie is saved or the cookie is removed.

---

## 8. Settings view

**Heading:** "Settings"

**1. Topics**
- Button "Edit the topics I know" → Topic picker in edit mode.

**2. AI coach (OpenRouter)**
- Text: "Optional. Create a free key at openrouter.ai/keys (link) and paste it
  here. It's checked with OpenRouter, then stored only in this app's local
  database."
- Password-style input (placeholder "sk-or-...")
- Buttons: "Save key" (busy "Checking…"), "Remove" (busy "Removing…")
- Messages: "Key saved (ending …abcd)." / "OpenRouter key removed." / "OpenRouter
  rejected that key. Copy it again from openrouter.ai/keys." / empty → "Paste
  your OpenRouter key first."
- Saving or removing updates the header's AI pill and the "Ask AI coach" button.

**3. Full solved list (LeetCode cookie)**
- Text: explains that LeetCode only shows the last ~20 solves publicly; the
  cookie fixes that; how to find it (leetcode.com logged in → DevTools →
  Application → Cookies); it works like a login, is stored only locally, sent
  only to leetcode.com, and can be removed any time.
- Password-style input (placeholder "LEETCODE_SESSION value")
- Buttons: "Save & import" (busy "Checking…"; saving also runs a sync),
  "Remove"
- Messages: "Cookie saved; your full solved list was imported." / "LeetCode
  cookie removed." / "LeetCode didn't accept that cookie. It may have expired;
  copy it again." / "That cookie belongs to '<owner>', not '<username>'." / empty →
  "Paste your LeetCode cookie first."

**4. Close**
- Button "Close settings" → back to the Dashboard (data reloads).

Secret fields are never displayed back after saving (the input clears).

---

## 9. Background behaviour the UI must reflect

- **First download** (about 15-30 s): all ~4,000 LeetCode problems, interview
  lists and difficulty ratings. Starts right after sign-up and runs while the
  user picks topics.
- **Auto-sync:** when the dashboard opens and the last sync is over 30 minutes
  old, a sync runs in the background (header shows "Syncing…"); panels refresh
  when it finishes.
- **What a sync does:** fetches profile stats, recent solves and recent failed
  attempts; with the cookie, also the full solved list, the
  attempted-but-unsolved list, and submission histories (exact tries and dates)
  for up to 150 problems per sync. Large accounts therefore improve over a few
  syncs.
- **Ratings are recomputed instantly** after: sync, logging an attempt, hint
  toggle, marking solved, adding/editing topics.
- **Busy states:** every button that calls the server shows a busy label and is
  disabled until the call finishes.
- **Messages:** each panel has its own inline message line (success or error),
  cleared when the user edits the related input.

---

## 10. Data available to the UI (server API)

All endpoints return JSON. Errors return a message (`detail`) suitable for
showing directly to the user.

| Endpoint | Purpose | Main fields returned |
|---|---|---|
| `GET /api/status` | Decide which view to show | `username`, `onboarded`, `synced`, `ai` (bool), `cookie` (bool), `cookie_expired` (bool), `last_synced` (unix time) |
| `POST /api/init` `{username, cookie}` | Sign up | `message` |
| `POST /api/sync` | Sync with LeetCode | `ok` |
| `GET /api/topics` | Topic picker data | list of categories → subtopics: `id`, `name`, `known`, `always`, `prereqs[]`, `problems` (count) |
| `POST /api/topics` `{known: [ids]}` | Save known topics | `known` (count), `added_prereqs[]` (names) |
| `POST /api/learned` `{text}` or `{ids}` | Mark learned | `subtopics[]`, `via` ("ai"/"text"/"id"), `note`, `added_prereqs[]` |
| `GET /api/learn-next` | Learn-next list | items: `id`, `name`, `category`, `prereqs[]`, `interview_problems` |
| `GET /api/stats` | Dashboard numbers | `username`, `overall`, `known_count`, `tracked_solved`, `subtopics[]` (`id`, `name`, `category`, `rating`, `rust`, `solved`, `last_practiced`, `breakdown`), `history[]` (`day`, `overall`), `learned[]` (`id`, `name`), `recent[]` (`id`, `slug`, `title`, `solved`, `tries`, `used_hint`, `source`, `attempted_at`) |
| `GET /api/ask?q=&n=` | Recommendations (plain or from a request) | `overall`, `picks[]`, `understood` (`subtopics[]`, `difficulties[]`, `interview_only`, `count`, `not_learned[]`), `via`, `note` |
| `GET /api/coach?q=&n=` | AI-ordered, explained picks | `ai` (bool), `overview`, `items[]` (pick fields + `why`, `focus`), `understood`, `note` |
| `POST /api/log` `{problem, tries, hint, failed}` | Log attempt | `title`, `changes[]` (`topic`, `before`, `after`) |
| `GET /api/attempts` | Problems you've attempted (latest attempt each), for the sidebar | list of `id`, `slug`, `title`, `number`, `difficulty`, `rating`, `badges[]`, `solved`, `tries`, `used_hint`, `source`, `attempted_at`, `subtopics[]`, `url` |
| `POST /api/mark` `{problem, action: solved\|hide}` | Already solved / not interested | `title`, `action` |
| `POST /api/resolve` `{problem, outcome: solved\|gave_up}` | A pick was solved or given up: reads your recent LeetCode submissions (two requests) for exact tries, else records it by hand | `title`, `outcome`, `found_on_leetcode`, `tries`, `changes[]` |
| `POST /api/problem/subtopics` `{problem, subtopics: [ids]}` | Correct which subtopics a problem trains (empty list = back to automatic); recomputes ratings | `title`, `subtopics[]` (names), `custom`, `changes[]` |
| `DELETE /api/user` | Delete the account and all its data (the problem catalogue stays) | `deleted`, `message` |
| `POST /api/attempts/{id}/hint` `{used}` | Hint toggle | `title`, `used_hint`, `changes[]` |
| `POST /api/settings/openrouter` `{value}` | Save/remove AI key (empty = remove) | `saved`, `message` |
| `POST /api/settings/leetcode` `{value}` | Save/remove cookie (empty = remove) | `saved`, `message` |

**Pick fields:** `slug`, `id` (problem number), `title`, `difficulty`,
`rating`, `kind` (practice / learned / revision / revisit), `reason`,
`subtopic`, `subtopics[]`, `badges[]`, `url`.

**Rating breakdown fields:** `solved`, `tracked`, `estimated` (bool),
`volume`, `difficulty`, `level`, `bands` (`Easy`/`Medium`/`Hard` counts),
`need` (5/10/20), `credit`, `quality`, `signals` (tracked attempts), `climb`.

---

## 11. Features available only on the command line (today)

Everything in the web UI also exists as commands (`python main.py …`), plus a
few that have **no web UI yet** and could be designed in:
- `topics`: a plain list of every subtopic with known/unknown status
- `next`: learn-next list (exists in UI)
- `hint <problem> [--undo]`: hint toggle by problem name (UI has it per recent row)
- `recommend --topic <subtopic>`: filter by one subtopic (UI covers it via the plain-language box)
- `init`, `sync --refresh` (re-download all problems), `set-key`, `set-cookie`, `serve`

Progress page: each subtopic's bar shows today's rating gain as a green
segment at its end (no number beside the name). The progress line shows the past 7 days.

There is currently **no UI** for: viewing or undoing "Not interested"
(hidden) problems, viewing problems marked "Already solved", switching the
LeetCode account after sign-up, or forcing a full re-download of problems.

---

## 12. Reference: categories and subtopics (roadmap order)

1. **Basics** (5): Arrays & strings fundamentals*; Basic math*; Recursion; Sorting & custom comparators; Divide & conquer (merge sort, quickselect)
2. **Arrays & Hashing** (4): Hash maps & sets (frequency counting); Prefix sums; Kadane's algorithm (max subarray); Matrix manipulation (spiral, rotate)
3. **Two Pointers** (2): Two pointers (opposite ends, merging); Fast & slow pointers (cycle detection)
4. **Sliding Window** (3): Sliding window (fixed size); Sliding window (variable size); Monotonic deque
5. **Stack** (3): Stack & queue basics; Monotonic stack; Expression evaluation & parsing
6. **Binary Search** (3): Binary search on sorted data; Binary search on rotated arrays; Binary search on the answer
7. **Linked List** (2): Linked list basics; In-place linked list reversal
8. **Trees** (5): Binary tree DFS (traversals, recursion); Binary tree BFS (level order); Binary search trees; Lowest common ancestor; Tree construction & serialization
9. **Tries** (2): Trie (prefix tree); Trie + DFS search (word search II)
10. **Heap / Priority Queue** (3): Heaps & top-K problems; Two heaps (running median); K-way merge
11. **Backtracking** (4): Subsets; Permutations; Combinations; Constraint search (N-Queens, Sudoku)
12. **Graphs** (8): Grid BFS/DFS (islands, flood fill); Graph DFS (adjacency lists); Graph BFS (shortest path, unweighted); Multi-source BFS; Cycle detection in graphs; Topological sort (Kahn's / DFS); Union-Find (DSU); Bipartite graphs & 2-coloring
13. **Advanced Graphs** (6): Dijkstra's algorithm; Bellman-Ford; Floyd-Warshall (all-pairs shortest path); Minimum spanning tree (Prim / Kruskal); Eulerian paths (Hierholzer); SCCs, bridges & articulation points (Tarjan)
14. **1-D DP** (3): 1-D DP basics (climbing stairs, house robber); Longest increasing subsequence (LIS); Unbounded knapsack (coin change)
15. **2-D DP** (9): 2-D grid DP (unique paths); LCS & edit distance (DP on two strings); 0/1 knapsack (subset sum); Palindrome DP; State machine DP (stock problems); Interval DP (burst balloons); DP on trees; Bitmask DP; Digit DP
16. **Greedy** (1): Greedy
17. **Intervals** (2): Intervals (merge, insert, overlap); Sweep line
18. **Math & Geometry** (4): Number theory (GCD, primes, sieve, modular); Combinatorics & probability; Geometry; Game theory (minimax, Nim)
19. **Bit Manipulation** (2): Bit manipulation basics (XOR tricks); Bitmask enumeration
20. **Strings (advanced)** (2): Rolling hash (Rabin-Karp); String matching (KMP, Z-algorithm)
21. **Advanced Data Structures** (5): Data structure design (LRU cache, iterators); Segment tree; Fenwick tree (BIT); Ordered sets / sorted containers; Rare advanced algorithms (flows, suffix arrays, ...)

\* always known

---

## 13. Content volumes (for sizing lists)

- Problems in the catalogue: ~4,100 (about 540 are in interview lists)
- Subtopics: 78; a typical user knows 20-60
- Recommendation list: 8 cards (6 with the AI coach)
- Learn-next list: up to 5
- Recent activity: 15 rows
- Radar chart: 8 axes
- Progress chart: one point per active day (grows over months)
- Ratings typically range ~800 to ~2100
