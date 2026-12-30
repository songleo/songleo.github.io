"""Run Lighthouse on loopback. Optionally retain only numeric metrics for comparison."""
import argparse
import functools
import json
import math
import os
import subprocess
import sys
import tempfile
import threading
import zipfile
import zlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
PAGES = ["/", "/posts/2021-12-23-argocd-learning-1/", "/archives/", "/topics/", "/search/"]
CATEGORIES = ("performance", "accessibility", "best-practices", "seo")
# Require both a 25% increase and a meaningful absolute change for lab metrics.
AUDITS = {"largest-contentful-paint": 500, "cumulative-layout-shift": 0.05, "total-blocking-time": 100}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def load_baseline(path):
    """Read one bounded JSON member as data. Never extract downloaded artifacts."""
    try:
        if not path or path.stat().st_size > 65536:
            return {}
        with zipfile.ZipFile(path) as archive:
            info = archive.getinfo("lighthouse.json")
            if info.file_size > 32768 or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                return {}
            pages = json.loads(archive.read(info))
        if not isinstance(pages, dict):
            return {}
        return {
            route: {key: value for key, value in row.items()
                    if type(value) in (float, int) and 0 <= value <= (100 if key in CATEGORIES else 1e7)
                    and key in (*CATEGORIES, *AUDITS)}
            for route, row in pages.items() if route in PAGES and isinstance(row, dict)
        }
    except (OSError, KeyError, ValueError, RuntimeError, EOFError, zipfile.BadZipFile, zlib.error):
        return {}


def measure(base, route, previous):
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp, "result.json")
        subprocess.run([
            str(ROOT / "node_modules/.bin/lighthouse"), base + route, "--quiet",
            "--output=json", f"--output-path={path}", "--only-categories=performance,accessibility,best-practices,seo",
            "--chrome-flags=--headless --disable-dev-shm-usage " + os.environ.get("LH_EXTRA_FLAGS", ""),
        ], check=True, timeout=120)
        report = json.loads(path.read_text(encoding="utf-8"))
    return print_scores(route, report, previous)


def print_scores(route, report, previous=None):
    if report.get("runtimeError") or report["audits"]["http-status-code"]["score"] != 1:
        raise RuntimeError(f"Lighthouse failed for {route}")
    row, metrics = [route], {}
    for name in (*CATEGORIES, *AUDITS):
        if route == "/search/" and name == "seo":
            row.append("noindex")
            continue
        score = name in CATEGORIES
        if score:
            value = round(report["categories"][name]["score"] * 100)
        else:
            value = report["audits"][name].get("numericValue")
            if value is None or not math.isfinite(value):
                row.append("—")
                continue
            value = round(value, 3) if name == "cumulative-layout-shift" else round(value)
        metrics[name] = value
        cell = str(value)
        reasons = ["below 90"] if score and value < 90 else []
        if previous and name in previous:
            old = previous[name]
            delta = round(value - old, 3)
            cell += f" ({delta:+g})"
            if (score and delta <= -5) or (not score and delta >= max(AUDITS[name], old * .25)):
                reasons.append(f"previously {old}")
        row.append(cell)
        if reasons and os.environ.get("GITHUB_ACTIONS") == "true":
            detail = f"scored {value}/100" if score else str(value)
            print(f"::warning title=Mobile Lighthouse::{route} {name} {detail} ({', '.join(reasons)}).",
                  file=sys.stderr)
    print("| " + " | ".join(row) + " |", flush=True)
    return metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, help="Previous lighthouse-metrics artifact ZIP")
    parser.add_argument("--output", type=Path, help="Optional JSON file for numeric metrics")
    args = parser.parse_args()
    if not all((DIST / route.strip("/") / "index.html").is_file() for route in PAGES):
        raise SystemExit("Missing pages. Run pnpm build first.")
    baseline = load_baseline(args.baseline)
    if args.baseline:
        print("Changes from the previous successful scheduled run are in parentheses.\n"
              if baseline else "No usable scheduled baseline. Showing current values only.\n")
    print("| Mobile | Performance | Accessibility | Best practices | SEO | LCP (ms) | CLS | TBT (ms) |")
    print("|---|---:|---:|---:|---:|---:|---:|---:|")
    metrics = {}
    handler = functools.partial(Handler, directory=str(DIST))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for route in PAGES:
                metrics[route] = measure(f"http://127.0.0.1:{server.server_port}", route, baseline.get(route))
        finally:
            server.shutdown()
    if args.output:
        args.output.write_text(json.dumps(metrics, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    main()
