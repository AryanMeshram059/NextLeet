"""AI coach: uses free models on OpenRouter to understand you and explain picks.

The numbers (skill model + recommender) decide WHICH problems you get.
The AI only (1) maps what you type to subtopics and (2) explains the picks and the
order to do them in. That way it can't
invent problems, and the app still works without it.

Setup: create a free key at https://openrouter.ai/keys and paste it into the
app's Settings (or set OPENROUTER_API_KEY). Optional: OPENROUTER_MODEL to force
one model (e.g. google/gemma-4-31b-it:free).
"""
import json
import os
import re
import time

import requests

CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"
MODELS_URL = "https://openrouter.ai/api/v1/models"

# Tried first when they're still free; the free list changes often, so anything
# missing is skipped and other free models fill in.
PREFERRED = [
    "google/gemma-4-31b-it:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "meta/muse-ember-1.1:free",
    "google/gemma-4-26b-a4b-it:free",
]
MAX_FALLBACKS = 3      # OpenRouter tries these in order if one is busy or down
MODEL_LIST_TTL = 3600  # re-check the free model list once an hour


class CoachUnavailable(Exception):
    """Raised when the AI coach can't answer; callers fall back to rule-based output."""


def resolve_key(saved_key):
    """Key saved in the app wins; the environment variable is the fallback."""
    return saved_key or os.environ.get("OPENROUTER_API_KEY")


_models_cache = {"at": 0, "models": []}


def _free_models():
    """Live list of free models: [(id, supports_json_schema)]."""
    if time.time() - _models_cache["at"] > MODEL_LIST_TTL:
        try:
            data = requests.get(MODELS_URL, timeout=20).json()["data"]
        except (requests.RequestException, ValueError, KeyError):
            if _models_cache["models"]:
                return _models_cache["models"]       # keep the last good list
            raise CoachUnavailable("AI coach: couldn't load OpenRouter's model list. Check your internet.")
        models = []
        for m in data:
            if m["id"].endswith(":free"):
                params = m.get("supported_parameters") or []
                models.append((m["id"], "structured_outputs" in params or "response_format" in params,
                               m.get("context_length") or 0))
        models.sort(key=lambda m: -m[2])
        _models_cache.update(at=time.time(), models=[(i, j) for i, j, _ in models])
    return _models_cache["models"]


def _pick_models(need_json):
    forced = os.environ.get("OPENROUTER_MODEL")
    if forced:
        return [forced]
    available = [(mid, js) for mid, js in _free_models() if js or not need_json]
    ids = [mid for mid, _ in available]
    ordered = [m for m in PREFERRED if m in ids] + [m for m in ids if m not in PREFERRED]
    if not ordered:
        raise CoachUnavailable("AI coach: no suitable free model is available on OpenRouter right now.")
    return ordered[:MAX_FALLBACKS]


def _extract_json(text):
    """Models without strict JSON mode sometimes wrap JSON in prose or ```fences```."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, flags=re.S)
        if match:
            try:
                return json.loads(match.group(0))
            except json.JSONDecodeError:
                pass
    raise CoachUnavailable("AI coach: the model's reply wasn't valid JSON. Try again.")


def _call(key, system, prompt, schema=None, max_tokens=4000):
    """One chat request. Returns parsed JSON when a schema is given, else text."""
    if not key:
        raise CoachUnavailable("AI coach is off: add your OpenRouter key in Settings (free at openrouter.ai/keys).")
    models = _pick_models(need_json=schema is not None)
    if schema:
        prompt += ("\n\nReply with only a JSON object matching this JSON Schema, no other text:\n"
                   + json.dumps(schema))
    body = {
        "models": models,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
        "max_tokens": max_tokens,
    }
    if schema:
        body["response_format"] = {"type": "json_schema",
                                   "json_schema": {"name": "reply", "strict": True, "schema": schema}}
    try:
        resp = requests.post(CHAT_URL, json=body, timeout=120, headers={
            "Authorization": f"Bearer {key}",
            "X-Title": "LeetCode Coach",     # shows the app name in your OpenRouter dashboard
        })
    except requests.RequestException:
        raise CoachUnavailable("AI coach: couldn't reach OpenRouter. Check your internet connection.")

    data = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
    if resp.status_code != 200 or "error" in data:
        err = data.get("error", {})
        code, msg = err.get("code", resp.status_code), err.get("message", resp.text[:200])
        hints = {401: "your OpenRouter key was rejected; update it in Settings", 402: "this needs credits on your account",
                 429: "free-tier rate limit reached; wait a minute (or the daily cap is used up)"}
        raise CoachUnavailable(f"AI coach: {hints.get(code, msg)}.")

    choice = (data.get("choices") or [{}])[0]
    text = (choice.get("message") or {}).get("content") or ""
    if not text.strip():
        raise CoachUnavailable("AI coach: the model returned an empty reply. Try again.")
    return _extract_json(text) if schema else re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()


SYSTEM = (
    "You are a friendly, practical DSA coach for a student who practises on LeetCode "
    "and learns new topics from YouTube videos. Be concise and encouraging. "
    "Never reveal full solutions; hints about the core idea are fine."
)


def map_subtopics(key, user_text, subtopics):
    """Free text ('watched a video on monotonic stacks') -> subtopic ids.
    `subtopics` is {id: name}; only ids from that list are kept."""
    ids = list(subtopics)
    schema = {
        "type": "object",
        "properties": {"subtopics": {"type": "array", "items": {"type": "string", "enum": ids}}},
        "required": ["subtopics"],
        "additionalProperties": False,
    }
    catalogue = "\n".join(f"{i}: {subtopics[i]}" for i in ids)
    prompt = (
        f"The student wrote: \"{user_text}\"\n\n"
        "Which DSA subtopics did they just learn? Pick the 1-3 most direct matches from this "
        "list (id: name). Prefer the most specific subtopic (e.g. 'Dijkstra' over 'Graph BFS').\n\n"
        f"{catalogue}"
    )
    result = _call(key, SYSTEM, prompt, schema=schema, max_tokens=1000)
    return [i for i in result.get("subtopics", []) if i in subtopics]


def parse_query(key, text, subtopics):
    """'3 medium DP problems for interviews' -> filters for the recommender."""
    ids = list(subtopics)
    schema = {
        "type": "object",
        "properties": {
            "subtopics": {"type": "array", "items": {"type": "string", "enum": ids}},
            "difficulties": {"type": "array", "items": {"type": "string", "enum": ["Easy", "Medium", "Hard"]}},
            "interview_only": {"type": "boolean"},
            "count": {"type": "integer"},
        },
        "required": ["subtopics", "difficulties", "interview_only", "count"],
        "additionalProperties": False,
    }
    catalogue = "\n".join(f"{i}: {subtopics[i]}" for i in ids)
    prompt = (
        f"A student asked a LeetCode practice app: \"{text}\"\n\n"
        "Turn it into filters. 'subtopics': the subtopics they mean (empty if none named; for a broad "
        "word like 'graphs' or 'dp' pick the 1-3 most fitting). 'difficulties': only if they named "
        "difficulty (e.g. 'easy', 'not too hard' -> Easy and Medium). 'interview_only': true if they "
        "mention interviews, placements, FAANG, NeetCode or Blind 75. 'count': how many problems they "
        "want (0 if not said).\n\nSubtopics (id: name):\n" + catalogue
    )
    r = _call(key, SYSTEM, prompt, schema=schema, max_tokens=1000)
    return {
        "subtopics": [i for i in r.get("subtopics", []) if i in subtopics],
        "difficulties": [d for d in r.get("difficulties", []) if d in ("Easy", "Medium", "Hard")],
        "interview_only": bool(r.get("interview_only")),
        "count": max(0, min(20, int(r.get("count") or 0))),
    }


def explain_picks(key, overall, topics, picks):
    """Order the recommended problems and say why each one, in plain words."""
    schema = {
        "type": "object",
        "properties": {
            "overview": {"type": "string"},
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "slug": {"type": "string", "enum": [p["slug"] for p in picks]},
                        "why": {"type": "string"},
                        "focus": {"type": "string"},
                    },
                    "required": ["slug", "why", "focus"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["overview", "items"],
        "additionalProperties": False,
    }
    prompt = (
        f"Student's overall level (Elo-style): {overall:.0f}\n"
        f"Subtopic ratings (weakest first): {json.dumps(topics)}\n\n"
        f"The recommender picked these problems: {json.dumps(picks)}\n\n"
        "Put them in the best order to solve (each should build on the last where possible). "
        "For each: 'slug' = the problem's slug exactly as given; 'why' = one sentence on why it's "
        "a good pick for this student now; 'focus' = one sentence on the key idea to watch for, "
        "without giving the solution. 'overview' = two sentences on what this set trains overall."
    )
    result = _call(key, SYSTEM, prompt, schema=schema)
    if not isinstance(result.get("items"), list):
        raise CoachUnavailable("AI coach: the model's reply was missing the problem list. Try again.")
    result["items"] = [i for i in result["items"] if isinstance(i, dict) and "slug" in i]
    result.setdefault("overview", "")
    for i in result["items"]:
        i.setdefault("why", "")
        i.setdefault("focus", "")
    return result


def check_key(key):
    """True if OpenRouter accepts the key (checked once, when you save it)."""
    try:
        resp = requests.get("https://openrouter.ai/api/v1/key", timeout=20,
                            headers={"Authorization": f"Bearer {key}"})
    except requests.RequestException:
        raise CoachUnavailable("Couldn't reach OpenRouter to check the key. Check your internet.")
    return resp.status_code == 200
