"""Advisory external link monitor. Only aggregate counts go to stdout.

Run after building, e.g. python scripts/check_external.py --report ~/links.json
The private report uses the page and 1-based occurrence of the external link
in the HTML (anchors and images), never URL paths, queries or server messages.
"""
import argparse
import hashlib
import http.client
import ipaddress
import json
import os
import queue
import re
import socket
import ssl
import subprocess
import tempfile
import threading
import time
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote, unquote, urljoin, urlsplit

from check_content import HOSTS, ROOT, Page, srcset_urls

# Skip lab and placeholder URLs before DNS, even if a wildcard resolves.
RESERVED = HOSTS | {
    "localhost", "local", "internal", "test", "example", "invalid", "lan",
    "home.arpa", "onion", "example.com", "example.net", "example.org",
    "demo.com", "yourwebsite.com", "automation-system.com", "nip.io", "sslip.io",
}
LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
SENSITIVE = re.compile(
    r"(?:^|[?&/;])(?:[\w-]*(?:token|signature|secret|password|api[_-]?key)|"
    r"key|sig|auth|code|credential|session|accesskeyid|x-amz-\w+)=",
    re.I,
)


def target(url):
    """Normalize and screen both source and redirect URLs, before connecting."""
    if len(url) > 4096 or re.search(r"[\\\x00-\x1f\x7f]", url):
        raise ValueError
    part = urlsplit(url)
    host = (part.hostname or "").rstrip(".")
    port = {"http": 80, "https": 443}.get(part.scheme)
    labels = host.split(".")
    if (not port or part.port not in (None, port) or part.username is not None
            or len(host) > 253 or len(labels) < 2 or not labels[-1].isalpha()
            or not all(LABEL.fullmatch(label) for label in labels)
            or any(host == suffix or host.endswith("." + suffix) for suffix in RESERVED)
            or "apps" in labels[1:-1] or SENSITIVE.search(unquote(url))):
        raise ValueError
    return part._replace(netloc=host, path=part.path or "/", fragment="").geturl()


def collect(dist):
    """Only built article pages and the standalone About page are in scope."""
    if not (dist / "index.html").is_file():
        raise ValueError
    refs = defaultdict(list)
    pages = 0
    for file in [dist / "about/index.html", *sorted((dist / "posts").rglob("index.html"))]:
        if not file.is_file() or not file.resolve().is_relative_to(dist.resolve()):
            continue
        page = Page(file.read_text(encoding="utf-8"))
        if file.parent != dist / "about" and not any(
            tag == "meta" and a.get("property") == "og:type" and a.get("content") == "article"
            for tag, a in page.elements
        ):
            continue
        pages += 1
        source = file.relative_to(dist).as_posix()
        number = 0
        for tag, attrs in page.elements:
            if tag not in ("a", "img", "source"):
                continue
            values = [attrs.get("href" if tag == "a" else "src") or ""]
            if tag != "a":
                values.extend(srcset_urls(attrs.get("srcset") or ""))
            for raw in values:
                raw = raw.strip()
                if not re.match(r"^(?:https?:)?//", raw, re.I):
                    continue
                url = ("https:" if raw.startswith("//") else "") + raw.split("#")[0]
                try:
                    if (urlsplit(url).hostname or "").rstrip(".") in HOSTS:
                        continue
                    url = target(url)
                except ValueError:
                    pass  # Keep an opaque record of skipped URLs.
                number += 1
                refs[url].append({"source": source, "occurrence": number})
    if not pages:
        raise ValueError
    return pages, refs


def public_ip(host, port):
    # IPv4 only. Reject mixed answers; never pass a hostname to connect().
    answers = socket.getaddrinfo(host + ".", port, socket.AF_INET, socket.SOCK_STREAM)
    addresses = [ipaddress.IPv4Address(a[4][0]) for a in answers]
    # Azure's platform endpoint is reachable on a nominally public address.
    # Python <3.13 also reports some IETF special-purpose addresses as global.
    if not addresses or any(not ip.is_global or ip.is_multicast or ip.is_reserved
                            or str(ip) == "168.63.129.16" or str(ip).startswith("192.0.0.")
                            for ip in addresses):
        raise ValueError
    return str(addresses[0])


def proxy_available():
    # Older curl versions ignore --max-filesize on chunked responses.
    try:
        version = subprocess.run(["curl", "-q", "--version"], capture_output=True, timeout=3)
    except (OSError, subprocess.TimeoutExpired):
        return False
    match = re.match(rb"curl (\d+)\.(\d+)", version.stdout)
    return bool(match and tuple(map(int, match.groups())) >= (8, 4))


def proxy_request(part, path, method, timeout):
    """Use curl 8.4+ for HTTP and TLS proxies. Never follow redirects here."""
    key = part.scheme + "_proxy"
    proxy = os.environ.get(key) or os.environ.get(key.upper())
    if not proxy or not re.match(r"^https?://", proxy, re.I) or not urlsplit(proxy).hostname:
        raise OSError("Missing trusted proxy")
    # Keep credentials and request URLs out of argv, logs and tracebacks. Ignore
    # personal curl configs and never silently bypass the proxy via NO_PROXY.
    url = f"{part.scheme}://{part.hostname}{path}"
    config = f"proxy = {json.dumps(proxy)}\nurl = {json.dumps(url)}\n"
    args = ["curl", "-q", "--config", "-", "--noproxy", "", "--silent", "--globoff",
            "--proto", "=http,https", "--max-time", f"{max(0.001, timeout):.3f}",
            "--max-filesize", "1", "--output", os.devnull,
            "--user-agent", "RebornCodingLife-LinkCheck/1.0",
            "--write-out", "%{response_code}\n%header{location}"]
    if method == "HEAD":
        args.append("--head")
    try:
        result = subprocess.run(args, input=config.encode(), capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise TimeoutError from None
    if result.returncode == 28:
        raise TimeoutError
    if result.returncode in (35, 60):
        raise ssl.SSLError
    # 63 means curl stopped before downloading the body as requested.
    code, _, location = result.stdout.partition(b"\n")
    if result.returncode not in (0, 63) or not code.isdigit() or int(code) == 0:
        raise OSError("Proxy request failed")
    return int(code), location.decode("latin-1") or None


def request(url, method, timeout, trusted_proxy=False):
    part = urlsplit(url)
    secure = part.scheme == "https"
    port = 443 if secure else 80
    ip = public_ip(part.hostname, port)
    path = quote(part.path, safe="/%:@!$&'()*+,;=-._~")
    if part.query:
        path += "?" + quote(part.query, safe="/%?:@!$&'()*+,;=-._~")
    if trusted_proxy:
        return proxy_request(part, path, method, timeout)
    conn = http.client.HTTPConnection(part.hostname, port, timeout=timeout)
    try:
        conn.sock = socket.create_connection((ip, port), timeout)
        if secure:
            conn.sock = ssl.create_default_context().wrap_socket(
                conn.sock, server_hostname=part.hostname)
        conn.request(method, path, headers={"User-Agent": "RebornCodingLife-LinkCheck/1.0",
                                            "Connection": "close"})
        with conn.getresponse() as response:
            # Never download response bodies, execute scripts or persist cookies.
            return response.status, response.getheader("Location")
    finally:
        conn.close()


def classify(code):
    if 200 <= code < 300:
        return "ok"
    if code in (404, 410):
        return "not_found"
    if code in (401, 403, 451):
        return "restricted"
    if code == 429:
        return "rate_limited"
    if 400 <= code < 500:
        return "other_4xx"
    if 500 <= code < 600:
        return "server_error"
    return "unexpected"


class Monitor:
    def __init__(self, timeout, budget, delay, trusted_proxy=False):
        self.timeout = timeout
        self.deadline = time.monotonic() + budget
        self.delay = delay
        self.trusted_proxy = trusted_proxy
        self.ready = defaultdict(float)
        self.locks = defaultdict(threading.Lock)
        self.paused = set()

    def probe(self, original):
        url = original
        seen = set()
        method = "HEAD"
        try:
            while True:
                url = target(url)
                if url in seen or len(seen) > 5:
                    return "redirect_limit", None
                host = urlsplit(url).hostname
                with self.locks[host]:
                    if host in self.paused:
                        return "deferred", None
                    wait = max(0, self.ready[host] - time.monotonic())
                    if time.monotonic() + wait >= self.deadline:
                        return "budget", None
                    time.sleep(wait)
                    remaining = self.deadline - time.monotonic()
                    if remaining <= 0:
                        return "budget", None
                    self.ready[host] = time.monotonic() + self.delay
                    code, location = request(url, method, min(self.timeout, remaining), self.trusted_proxy)
                    if code == 429:
                        self.paused.add(host)
                # Some servers don't implement HEAD or return misleading 404s.
                if method == "HEAD" and code in (404, 405, 410, 501):
                    method = "GET"
                    continue
                if code not in (301, 302, 303, 307, 308):
                    return classify(code), code
                if not location:
                    return "invalid_redirect", code
                seen.add(url)
                next_url = target(urljoin(url, location))
                if url.startswith("https:") and not next_url.startswith("https:"):
                    return "blocked_redirect", code
                url = next_url
        except ValueError:
            return ("blocked_redirect" if seen else "skipped"), None
        except socket.gaierror:
            return "dns_error", None
        except ssl.SSLError:
            return "tls_error", None
        except TimeoutError:
            return "timeout", None
        except (OSError, http.client.HTTPException):
            return "network_error", None

    def run(self, refs, workers):
        groups = defaultdict(list)
        records = {}
        for url, sources in refs.items():
            key = hashlib.sha256(url.encode()).hexdigest()[:16]
            records[url] = {"id": key, "sources": sources, "status": "budget"}
            try:
                host = urlsplit(target(url)).hostname
            except ValueError:
                records[url]["status"] = "skipped"
                continue
            groups[host].append(url)
            records[url]["host"] = host

        pending = queue.Queue()
        for group in sorted(groups.values(), key=len, reverse=True):
            pending.put(group)
        results = queue.Queue()

        def worker():
            while time.monotonic() < self.deadline:
                try:
                    group = pending.get_nowait()
                except queue.Empty:
                    return
                for url in group:
                    if time.monotonic() >= self.deadline:
                        return
                    results.put((url, *self.probe(url)))

        # DNS resolution can outlast socket timeouts. Daemon workers don't keep
        # the CLI alive past its total budget; only the main thread writes files.
        threads = [threading.Thread(target=worker, daemon=True)
                   for _ in range(min(workers, len(groups)))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(max(0, self.deadline - time.monotonic()))
        while not results.empty():
            url, status, code = results.get()
            records[url].update(status=status, code=code)
            if status == "not_found":
                records[url]["confirmed_by"] = "GET"
        return list(records.values())


def save(report, data):
    with tempfile.NamedTemporaryFile(mode="w", dir=report.parent, delete=False,
                                     encoding="utf-8") as stream:
        json.dump(data, stream, ensure_ascii=False, indent=2)
    os.replace(stream.name, report)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--timeout", type=float, default=8)
    parser.add_argument("--budget", type=float, default=1200)
    parser.add_argument("--delay", type=float, default=1)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument(
        "--trusted-proxy", action="store_true",
        help="Use HTTP_PROXY/HTTPS_PROXY via curl 8.4+ after local public IPv4 checks. "
             "The proxy resolves names independently; only use a trusted proxy that "
             "blocks private destinations. No direct fallback.")
    args = parser.parse_args()
    if args.trusted_proxy and not proxy_available():
        parser.error("Trusted proxy mode requires curl 8.4 or later")
    if not (0 < args.timeout <= 60 and 0 < args.budget <= 3600 and
            0.25 <= args.delay <= 60 and 1 <= args.workers <= 12):
        parser.error("Invalid timeout, budget, delay or worker limit")
    if any(args.report.resolve().is_relative_to(path.resolve())
           for path in (args.dist, ROOT / "public")):
        parser.error("Keep reports outside the published site")
    try:
        monitor = Monitor(args.timeout, args.budget, args.delay, args.trusted_proxy)
        pages, refs = collect(args.dist)
        links = monitor.run(refs, args.workers)
        counts = Counter(link["status"] for link in links)
        summary = {"pages": pages, "unique": len(links), "counts": counts,
                   "no_success": not counts["ok"]}
        save(args.report, {"summary": summary, "links": links})
        print(json.dumps(summary, sort_keys=True))
        if summary["no_success"]:
            raise SystemExit(1)
    except (OSError, ValueError):
        parser.error("Cannot read built pages or write private report")


if __name__ == "__main__":
    main()
