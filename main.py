"""LeetCode coach: command-line entry point.

    python main.py init <leetcode-username>     set up your profile
    python main.py sync [--refresh]             fetch problems + your latest solves
    python main.py topics                       list subtopics ([x] = you know it)
    python main.py topics --set id1,id2,...     set the subtopics you know
    python main.py learned "<what you learned>" mark a subtopic learned (2-week boost)
    python main.py next                         subtopics to learn next
    python main.py stats                        your rating in every known subtopic
    python main.py recommend [--topic T] [-n N]
    python main.py ask "3 medium dp problems for interviews"
    python main.py hint <problem> [--undo]      you used a hint on a synced solve
    python main.py log <problem> [--tries N] [--hint] [--failed]
    python main.py solved <problem>             already solved: never recommend it
    python main.py hide <problem>               never show this problem again
    python main.py coach [--topic T]            AI-ordered picks (needs OpenRouter key)
    python main.py set-key                      save your OpenRouter key
    python main.py set-cookie                   save your LeetCode cookie (full solved list)
    python main.py serve                        open the web dashboard
"""
import argparse
import getpass
import sys

import ai_coach
import db
import service

sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to a narrower encoding


def cmd_init(args):
    print(service.init_user(args.username))
    print("Next: python main.py sync, then python main.py topics --set ...")


def cmd_sync(args):
    service.sync(refresh=args.refresh)


def cmd_topics(args):
    if args.set:
        r = service.set_known([i.strip() for i in args.set.split(",") if i.strip()])
        print(f"You now know {r['known']} subtopics.")
        if r["added_prereqs"]:
            print("Also added their prerequisites:", ", ".join(r["added_prereqs"]))
        return
    for g in service.topics():
        print(f"\n{g['category']}")
        for s in g["subtopics"]:
            mark = "x" if s["known"] else " "
            print(f"  [{mark}] {s['id']:<28} {s['name']}  ({s['problems']} problems)")


def cmd_learned(args):
    r = service.mark_learned(args.text)
    print(f"Marked learned: {', '.join(r['subtopics'])}. Boosted for 2 weeks.")
    if r["added_prereqs"]:
        print("Also added prerequisites:", ", ".join(r["added_prereqs"]))


def cmd_next(args):
    for n in service.learn_next():
        print(f"- {n['name']}  ({n['category']}; unlocks {n['interview_problems']} interview problems)")


def cmd_stats(args):
    s = service.stats()
    print(f"\n{s['username']}  -  overall level {s['overall']}  ({s['known_count']} subtopics known)\n")
    for t in s["subtopics"]:
        tag = "  (provisional)" if t["provisional"] else ""
        print(f"{t['name'][:44]:<46}{t['rating']:>6} ± {t['deviation']:<4}{t['solved']:>6} solved{tag}")


def cmd_recommend(args):
    overall, picks = service.recommend(args.topic, args.n)
    print(f"\nYour overall level: {overall:.0f}\n")
    for i, p in enumerate(picks, 1):
        badges = f"  [{', '.join(p['badges'])}]" if p["badges"] else ""
        print(f"{i}. [{p['id']}] {p['title']}  ({p['difficulty']}, rated {p['rating']}){badges}")
        print(f"   {p['reason']}\n   {p['url']}\n")
    if not picks:
        print("No matching problems. Mark more subtopics as known: python main.py topics")


def cmd_ask(args):
    r = service.ask(args.text, args.n)
    u = r["understood"]
    parts = u["difficulties"] + u["subtopics"] + (["interview lists only"] if u["interview_only"] else [])
    print(f"Understood{' (by AI)' if r['via'] == 'ai' else ''}: {' · '.join(parts) or 'no filters'} · {u['count']} problems")
    if u["not_learned"]:
        print(f"(Not marked learned yet: {', '.join(u['not_learned'])}; showing anyway.)")
    print()
    for i, p in enumerate(r["picks"], 1):
        badges = f"  [{', '.join(p['badges'])}]" if p["badges"] else ""
        print(f"{i}. [{p['id']}] {p['title']}  ({p['difficulty']}, rated {p['rating']}){badges}")
        print(f"   {p['reason']}\n   {p['url']}\n")


def cmd_hint(args):
    r = service.set_hint_for_problem(args.problem, not args.undo)
    print(f"{r['title']}: {'solved with a hint' if r['used_hint'] else 'hint removed'}.")
    for c in r["changes"]:
        print(f"  {c['topic']:<40} {c['before']} -> {c['after']}  ({c['after'] - c['before']:+d})")


def cmd_log(args):
    r = service.log_attempt(args.problem, args.tries, args.hint, args.failed)
    print(f"Logged {r['title']}.")
    for c in r["changes"]:
        print(f"  {c['topic']:<40} {c['before']} -> {c['after']}  ({c['after'] - c['before']:+d})")


def cmd_mark(action):
    def run(args):
        r = service.mark_problem(args.problem, action)
        print(f"{r['title']}: " + ("marked solved." if action == "solved" else "hidden."))
    return run


def cmd_coach(args):
    r = service.coach_explain(args.topic, args.n)
    if not r["ai"]:
        print(f"({r.get('note', 'AI coach unavailable')} Showing plain recommendations.)\n")
    if r["overview"]:
        print(r["overview"], "\n")
    for i, p in enumerate(r["items"], 1):
        print(f"{i}. [{p['id']}] {p['title']}  ({p['difficulty']}, rated {p['rating']})")
        print(f"   why:   {p['why']}")
        if p["focus"]:
            print(f"   focus: {p['focus']}")
        print(f"   {p['url']}\n")


def cmd_set_key(args):
    print(service.set_openrouter_key(getpass.getpass("OpenRouter key (input hidden, empty to remove): "))["message"])


def cmd_set_cookie(args):
    print("Copy the LEETCODE_SESSION cookie from your browser while logged in to leetcode.com.")
    print(service.set_leetcode_cookie(getpass.getpass("Cookie (input hidden, empty to remove): "))["message"])


def cmd_serve(args):
    import uvicorn
    print(f"Dashboard: http://127.0.0.1:{args.port}")
    uvicorn.run("server:app", host="127.0.0.1", port=args.port)


def main():
    parser = argparse.ArgumentParser(description="Your personal LeetCode coach")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("init", help="set up with your LeetCode username")
    p.add_argument("username")
    p.set_defaults(func=cmd_init)

    p = sub.add_parser("sync", help="fetch problems and your recent solves")
    p.add_argument("--refresh", action="store_true", help="re-download problems and interview lists")
    p.set_defaults(func=cmd_sync)

    p = sub.add_parser("topics", help="list subtopics, or set the ones you know")
    p.add_argument("--set", help="comma-separated subtopic ids")
    p.set_defaults(func=cmd_topics)

    p = sub.add_parser("learned", help="mark a subtopic you just learned")
    p.add_argument("text", help="e.g. 'dijkstra' or 'watched a video on monotonic stacks'")
    p.set_defaults(func=cmd_learned)

    sub.add_parser("next", help="subtopics to learn next").set_defaults(func=cmd_next)
    sub.add_parser("stats", help="your subtopic ratings").set_defaults(func=cmd_stats)

    p = sub.add_parser("recommend", help="what to solve next")
    p.add_argument("--topic", help="only this subtopic, e.g. 'sliding window'")
    p.add_argument("-n", type=int, default=8)
    p.set_defaults(func=cmd_recommend)

    p = sub.add_parser("ask", help="ask in plain words")
    p.add_argument("text")
    p.add_argument("-n", type=int, default=8)
    p.set_defaults(func=cmd_ask)

    p = sub.add_parser("hint", help="mark that you used a hint on a synced solve")
    p.add_argument("problem")
    p.add_argument("--undo", action="store_true")
    p.set_defaults(func=cmd_hint)

    p = sub.add_parser("log", help="log an attempt (tries, hints, failures)")
    p.add_argument("problem", help="problem number, slug or exact title")
    p.add_argument("--tries", type=int)
    p.add_argument("--hint", action="store_true")
    p.add_argument("--failed", action="store_true")
    p.set_defaults(func=cmd_log)

    for action in ("solved", "hide"):
        p = sub.add_parser(action, help="already solved" if action == "solved" else "never show again")
        p.add_argument("problem")
        p.set_defaults(func=cmd_mark(action))

    p = sub.add_parser("coach", help="AI-ordered recommendations (OpenRouter)")
    p.add_argument("--topic")
    p.add_argument("-n", type=int, default=6)
    p.set_defaults(func=cmd_coach)

    sub.add_parser("set-key", help="save your OpenRouter key").set_defaults(func=cmd_set_key)
    sub.add_parser("set-cookie", help="save your LeetCode session cookie").set_defaults(func=cmd_set_cookie)

    p = sub.add_parser("serve", help="start the web dashboard")
    p.add_argument("--port", type=int, default=8000)
    p.set_defaults(func=cmd_serve)

    args = parser.parse_args()
    try:
        args.func(args)
    except (db.NoUserError, ValueError) as exc:
        raise SystemExit(str(exc) + ("  Run: python main.py init <username>" if isinstance(exc, db.NoUserError) else ""))
    except ai_coach.CoachUnavailable as exc:
        raise SystemExit(str(exc))


if __name__ == "__main__":
    main()
