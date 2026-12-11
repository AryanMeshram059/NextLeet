"""One command to set up and open NextLeet.

    python start.py              install what's missing, build the UI if needed, start, open the browser
    python start.py --dev        same, but run the UI with hot reload (Vite) for development
    python start.py --rebuild    force a fresh UI build
    python start.py --port 9000  use another port
    python start.py --no-browser don't open the browser

Only the Python standard library is used here, so this works on a fresh clone
before any dependency is installed. Safe to run every time: steps that are
already done are skipped.
"""
import argparse
import importlib.util
import os
import shutil
import socket
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FRONTEND = ROOT / "frontend"
DIST_INDEX = FRONTEND / "dist" / "index.html"
PY_DEPS = ("requests", "fastapi", "uvicorn")


def say(msg):
    print(f"[nextleet] {msg}", flush=True)


def fail(msg):
    print(f"[nextleet] {msg}", file=sys.stderr, flush=True)
    sys.exit(1)


def run(cmd, cwd=ROOT):
    say("$ " + " ".join(str(c) for c in cmd))
    if subprocess.call([str(c) for c in cmd], cwd=cwd) != 0:
        fail(f"Command failed: {' '.join(str(c) for c in cmd)}")


def ensure_python():
    if sys.version_info < (3, 10):
        fail(f"Python 3.10+ is needed (this is {sys.version.split()[0]}).")
    missing = [m for m in PY_DEPS if importlib.util.find_spec(m) is None]
    if missing:
        say(f"Installing Python packages ({', '.join(missing)} missing)...")
        run([sys.executable, "-m", "pip", "install", "-r", ROOT / "requirements.txt"])
    else:
        say("Python packages: OK")


def npm():
    path = shutil.which("npm")
    if not path:
        fail("Node.js (with npm) is needed to build the interface: install the LTS from https://nodejs.org, then run this again.")
    return path


def newest_mtime(*paths):
    latest = 0.0
    for p in paths:
        if p.is_file():
            latest = max(latest, p.stat().st_mtime)
        elif p.is_dir():
            for f in p.rglob("*"):
                if f.is_file():
                    latest = max(latest, f.stat().st_mtime)
    return latest


def ensure_frontend(rebuild=False, build=True):
    npm_cmd = npm()
    # npm records what it installed in node_modules/.package-lock.json; reinstall
    # only when that is missing or older than the project's lockfile.
    installed = FRONTEND / "node_modules" / ".package-lock.json"
    lock = FRONTEND / "package-lock.json"
    if not installed.exists() or (lock.exists() and lock.stat().st_mtime > installed.stat().st_mtime):
        say("Installing interface packages (first run takes a minute)...")
        run([npm_cmd, "install"], cwd=FRONTEND)
    else:
        say("Interface packages: OK")
    if not build:
        return
    sources = newest_mtime(FRONTEND / "src", FRONTEND / "index.html", FRONTEND / "package.json",
                           FRONTEND / "vite.config.ts", FRONTEND / "public")
    if rebuild or not DIST_INDEX.exists() or DIST_INDEX.stat().st_mtime < sources:
        say("Building the interface...")
        run([npm_cmd, "run", "build"], cwd=FRONTEND)
    else:
        say("Interface build: up to date")


def port_free(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def wait_for(port, timeout=40):
    end = time.time() + timeout
    while time.time() < end:
        if not port_free(port):
            return True
        time.sleep(0.3)
    return False


def main():
    ap = argparse.ArgumentParser(description="Set up and open NextLeet.")
    ap.add_argument("--dev", action="store_true", help="run the UI with hot reload (Vite on :5173)")
    ap.add_argument("--rebuild", action="store_true", help="force a fresh UI build")
    ap.add_argument("--port", type=int, default=8000, help="API/app port (default 8000)")
    ap.add_argument("--no-browser", action="store_true", help="don't open the browser")
    args = ap.parse_args()

    os.chdir(ROOT)
    ensure_python()
    ensure_frontend(rebuild=args.rebuild, build=not args.dev)

    if not port_free(args.port):
        fail(f"Port {args.port} is already in use. Is NextLeet already running? Try --port 8001.")

    server = subprocess.Popen([sys.executable, "main.py", "serve", "--port", str(args.port)], cwd=ROOT)
    procs = [server]
    try:
        if not wait_for(args.port):
            fail("The server didn't start. See the messages above.")
        url = f"http://127.0.0.1:{args.port}"
        if args.dev:
            # Vite proxies /api to :8000, so dev mode expects the default port.
            vite = subprocess.Popen([npm(), "run", "dev", "--", "--port", "5173", "--strictPort"], cwd=FRONTEND)
            procs.append(vite)
            url = "http://localhost:5173"
            wait_for(5173)
        say(f"NextLeet is running at {url}  (Ctrl+C to stop)")
        if not args.no_browser:
            webbrowser.open(url)
        while all(p.poll() is None for p in procs):
            time.sleep(0.5)
    except KeyboardInterrupt:
        say("Stopping...")
    finally:
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()


if __name__ == "__main__":
    main()
