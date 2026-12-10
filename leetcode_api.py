"""Talks to LeetCode's GraphQL API (the same one leetcode.com uses itself)."""
import os
import time
from concurrent.futures import ThreadPoolExecutor

import requests

GRAPHQL_URL = "https://leetcode.com/graphql"
RATINGS_URL = "https://raw.githubusercontent.com/zerotrac/leetcode_problem_rating/main/data.json"
HEADERS = {
    "Content-Type": "application/json",
    "Referer": "https://leetcode.com",
    "User-Agent": "Mozilla/5.0 (leetcode-coach)",
}


def _query(query, variables, session_cookie=None):
    headers = dict(HEADERS)
    if session_cookie:
        headers["Cookie"] = f"LEETCODE_SESSION={session_cookie}"
    resp = requests.post(GRAPHQL_URL, json={"query": query, "variables": variables},
                         headers=headers, timeout=30)
    resp.raise_for_status()
    body = resp.json()
    if body.get("errors"):
        raise RuntimeError(f"LeetCode API error: {body['errors']}")
    return body["data"]


QUESTION_LIST = """
query($skip: Int, $limit: Int, $filters: QuestionListFilterInput) {
  questionList(categorySlug: "", limit: $limit, skip: $skip, filters: $filters) {
    total: totalNum
    data {
      questionFrontendId title titleSlug difficulty acRate isPaidOnly likes dislikes
      topicTags { name slug }
    }
  }
}"""


PAGE_SIZE = 100   # LeetCode caps each request at 100 problems
WORKERS = 10      # parallel requests: ~16s for all problems; more risks rate limits


def _fetch_page(skip, filters, session_cookie):
    for attempt in range(3):   # retry a page that fails, instead of failing the whole sync
        try:
            return _query(QUESTION_LIST, {"skip": skip, "limit": PAGE_SIZE, "filters": filters},
                          session_cookie)["questionList"]
        except (requests.RequestException, RuntimeError):
            if attempt == 2:
                raise
            time.sleep(1 + attempt)


def fetch_all_problems(filters=None, session_cookie=None):
    """Every problem on LeetCode (about 4,000). The first page tells us the total;
    the remaining ~40 pages are fetched in parallel, since each request mostly
    waits on the network."""
    filters = filters or {}
    first = _fetch_page(0, filters, session_cookie)
    total, problems = first["total"], list(first["data"])
    skips = range(PAGE_SIZE, total, PAGE_SIZE)
    done = 1
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        for page in pool.map(lambda s: _fetch_page(s, filters, session_cookie), skips):
            problems.extend(page["data"])
            done += 1
            print(f"  fetched {min(done * PAGE_SIZE, total)}/{total} problems", end="\r")
    print()
    return problems


def fetch_contest_ratings():
    """Community-computed difficulty ratings for contest problems, keyed by slug."""
    resp = requests.get(RATINGS_URL, timeout=30)
    resp.raise_for_status()
    return {item["TitleSlug"]: item["Rating"] for item in resp.json()}


def fetch_user_profile(username):
    try:
        return _fetch_user_profile(username)
    except RuntimeError as exc:
        if "does not exist" in str(exc):
            raise ValueError(f"LeetCode user '{username}' not found. Check the spelling.")
        raise


def _fetch_user_profile(username):
    data = _query("""
    query($u: String!) {
      matchedUser(username: $u) {
        username
        tagProblemCounts {
          advanced     { tagName tagSlug problemsSolved }
          intermediate { tagName tagSlug problemsSolved }
          fundamental  { tagName tagSlug problemsSolved }
        }
        submitStatsGlobal { acSubmissionNum { difficulty count } }
      }
      userContestRanking(username: $u) { rating attendedContestsCount }
    }""", {"u": username})
    if data["matchedUser"] is None:
        raise ValueError(f"LeetCode user '{username}' not found.")
    user = data["matchedUser"]
    stats = {x["difficulty"].lower(): x["count"] for x in user["submitStatsGlobal"]["acSubmissionNum"]}
    contest = data.get("userContestRanking") or {}
    user["profile"] = {"easy": stats.get("easy", 0), "medium": stats.get("medium", 0), "hard": stats.get("hard", 0),
                       "contest_rating": contest.get("rating"), "contests": contest.get("attendedContestsCount") or 0}
    return user


def fetch_recent_accepted(username, limit=50):
    """Recent accepted submissions. LeetCode only exposes about the last 20 publicly."""
    return _query("""
    query($u: String!, $l: Int!) {
      recentAcSubmissionList(username: $u, limit: $l) { id titleSlug timestamp }
    }""", {"u": username, "l": limit})["recentAcSubmissionList"]


def fetch_full_solved_list(cookie):
    """Your complete solved list. Needs your LEETCODE_SESSION cookie (entered
    in the app's settings). LeetCode doesn't show anyone's full list publicly."""
    if not cookie:
        return None
    solved = fetch_all_problems(filters={"status": "AC"}, session_cookie=cookie)
    return [p["titleSlug"] for p in solved]


def fetch_tried_list(cookie):
    """Problems you've attempted but never solved (needs your cookie)."""
    if not cookie:
        return None
    tried = fetch_all_problems(filters={"status": "TRIED"}, session_cookie=cookie)
    return [p["titleSlug"] for p in tried]


NEETCODE_URL = "https://raw.githubusercontent.com/neetcode-gh/leetcode/main/.problemSiteData.json"


def fetch_neetcode_lists():
    """NeetCode's problem list (MIT licensed): [(slug, list_name, group)]."""
    resp = requests.get(NEETCODE_URL, timeout=30)
    resp.raise_for_status()
    rows = []
    for p in resp.json():
        slug = p.get("link", "").strip("/").split("/")[0]
        if not slug:
            continue
        rows.append((slug, "neetcode-all", p.get("pattern", "")))
        if p.get("neetcode150"):
            rows.append((slug, "neetcode-150", p.get("pattern", "")))
        if p.get("blind75"):
            rows.append((slug, "blind-75", p.get("pattern", "")))
    return rows


def fetch_study_plan(plan_slug):
    """A LeetCode study plan: [(slug, plan_slug, group name)]."""
    data = _query("""
    query($s: String!) {
      studyPlanV2Detail(planSlug: $s) { planSubGroups { name questions { titleSlug } } }
    }""", {"s": plan_slug})
    return [(q["titleSlug"], plan_slug, g["name"])
            for g in data["studyPlanV2Detail"]["planSubGroups"] for q in g["questions"]]


def check_session_cookie(cookie):
    """Returns the LeetCode username the cookie belongs to, or None if it's not valid."""
    data = _query("query { userStatus { isSignedIn username } }", {}, session_cookie=cookie)
    status = data.get("userStatus") or {}
    return status.get("username") if status.get("isSignedIn") else None


def fetch_recent_submissions(username, limit=20):
    """Your last ~20 submissions of any status (public), used to count tries."""
    return _query("""
    query($u: String!, $l: Int) {
      recentSubmissionList(username: $u, limit: $l) { titleSlug statusDisplay timestamp }
    }""", {"u": username, "l": limit})["recentSubmissionList"] or []


def fetch_question_submissions(cookie, slug):
    """All your submissions to one problem (needs your cookie): [(timestamp, status)]."""
    data = _query("""
    query($s: String!) {
      questionSubmissionList(offset: 0, limit: 100, questionSlug: $s) {
        submissions { statusDisplay timestamp }
      }
    }""", {"s": slug}, session_cookie=cookie)
    subs = (data.get("questionSubmissionList") or {}).get("submissions") or []
    return sorted((int(x["timestamp"]), x["statusDisplay"]) for x in subs)
