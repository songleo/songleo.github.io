"""Run Lighthouse against the production build on loopback. No report uploads."""
import functools
import json
import os
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
PAGES = ["/", "/posts/2021-12-23-argocd-learning-1/", "/archives/", "/search/"]


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def measure(base, route):
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp, "result.json")
        subprocess.run([
            str(ROOT / "node_modules/.bin/lighthouse"), base + route, "--quiet",
            "--output=json", f"--output-path={path}", "--only-categories=performance,accessibility,best-practices,seo",
            "--chrome-flags=--headless --disable-dev-shm-usage " + os.environ.get("LH_EXTRA_FLAGS", ""),
        ], check=True, timeout=120)
        report = json.loads(path.read_text(encoding="utf-8"))
    print_scores(route, report)


def print_scores(route, report):
    if report.get("runtimeError") or report["audits"]["http-status-code"]["score"] != 1:
        raise RuntimeError(f"Lighthouse failed for {route}")
    scores = []
    for name in ("performance", "accessibility", "best-practices", "seo"):
        if route == "/search/" and name == "seo":
            scores.append("noindex")
        else:
            score = round(report["categories"][name]["score"] * 100)
            scores.append(str(score))
            if score < 90 and os.environ.get("GITHUB_ACTIONS") == "true":
                print(f"::warning title=Mobile Lighthouse::{route} {name} scored {score}/100 (below 90).",
                      file=sys.stderr)
    for audit in ("largest-contentful-paint", "cumulative-layout-shift", "total-blocking-time"):
        scores.append(report["audits"][audit].get("displayValue", "—"))
    print("| " + " | ".join([route, *scores]) + " |", flush=True)


def main():
    if not all((DIST / route.strip("/") / "index.html").is_file() for route in PAGES):
        raise SystemExit("Missing pages. Run pnpm build first.")
    print("| Mobile | Performance | Accessibility | Best practices | SEO | LCP | CLS | TBT |")
    print("|---|---:|---:|---:|---:|---:|---:|---:|")
    handler = functools.partial(Handler, directory=str(DIST))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for route in PAGES:
                measure(f"http://127.0.0.1:{server.server_port}", route)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
