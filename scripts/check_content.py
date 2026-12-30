"""Check rendered HTML using only the Python standard library; no network I/O."""

import argparse
import collections
import gzip
import json
import re
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://reborncodinglife.com/"
HOSTS = {"reborncodinglife.com", "www.reborncodinglife.com", "songleo.github.io"}
ASCII_WHITESPACE = " \t\n\r\f"


def srcset_urls(value):
    """Extract candidates without splitting commas inside URLs (including data:).

    Follow the HTML srcset URL/descriptor tokenization rules. Descriptor validity
    and browser source selection are outside this resource-existence check.
    https://html.spec.whatwg.org/multipage/images.html#parsing-a-srcset-attribute
    """
    position = 0
    while position < len(value):
        while position < len(value) and value[position] in ASCII_WHITESPACE + ",":
            position += 1
        start = position
        while position < len(value) and value[position] not in ASCII_WHITESPACE:
            position += 1
        url = value[start:position]
        if not url:
            return
        yield url.rstrip(",")
        if url.endswith(","):
            continue
        # Consume descriptors until the next comma outside parentheses.
        in_parens = False
        while position < len(value):
            char = value[position]
            position += 1
            if char == ")":
                in_parens = False
            elif char == "(" and not in_parens:
                in_parens = True
            elif char == "," and not in_parens:
                break


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.elements = []
        self.ids = set()
        self.title = ""
        self.in_title = False
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.elements.append((tag, attrs))
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        if tag == "a" and attrs.get("name"):
            self.ids.add(attrs["name"])
        if tag == "title":
            self.in_title = True

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data


def legacy_redirect_issues(pages, aliases):
    """Legacy redirects must match their published article, even without inbound links."""
    for post_id, paths in aliases.items():
        destination = f"/posts/{post_id}"
        published = f"posts/{post_id}/index.html" in pages
        for path in paths:
            file = path.strip("/") + "/index.html"
            page = pages.get(file)
            if not published:
                if page is not None:
                    yield ("orphan-redirect", file, destination)
                continue
            if page is None:
                yield ("missing-redirect", file, destination)
                continue
            refresh = [attrs.get("content", "").rstrip("/") for tag, attrs in page.elements
                       if tag == "meta" and attrs.get("http-equiv") == "refresh"]
            canonical = [attrs.get("href", "").rstrip("/") for tag, attrs in page.elements
                         if tag == "link" and attrs.get("rel") == "canonical"]
            noindex = any(tag == "meta" and attrs.get("name") == "robots"
                          and attrs.get("content") == "noindex" for tag, attrs in page.elements)
            if (refresh != [f"0;url={destination}"] or
                    canonical != [urljoin(SITE, destination)] or not noindex):
                yield ("invalid-redirect", file, destination)


def check(dist, exceptions):
    # POSIX relative strings enforce Linux filename case even when run on Windows.
    files = {p.relative_to(dist).as_posix() for p in dist.rglob("*") if p.is_file()}
    pages = {f: Page((dist / f).read_text(encoding="utf-8")) for f in sorted(files) if f.endswith(".html")}
    if "index.html" not in pages:
        raise ValueError("No built homepage. Run pnpm build before check:content.")
    aliases = json.loads((ROOT / "src/utils/legacyPosts.json").read_text(encoding="utf-8"))
    findings = set(legacy_redirect_issues(pages, aliases))
    # A warm Astro content cache can leave stale article markup even when
    # the independent responsive image route produced the correct files.
    previews = collections.defaultdict(set)
    for filename in files:
        match = re.fullmatch(r"responsive/([\w.-]+)-(\d+)\.webp", filename)
        if match:
            previews["/images/" + match[1]].add("/" + filename)
    titles = collections.defaultdict(list)
    descriptions = collections.defaultdict(list)
    for file, page in pages.items():
        route = "/" + file.removesuffix("index.html")
        og_types = [attrs.get("content", "") for tag, attrs in page.elements
                    if tag == "meta" and attrs.get("property") == "og:type"]
        if len(og_types) > 1:
            findings.add(("duplicate-og-type", file, ", ".join(og_types)))
        if og_types == ["article"]:
            titles[" ".join(page.title.split()).casefold()].append(file)
            summaries = [" ".join((attrs.get("content") or "").split()).casefold()
                         for tag, attrs in page.elements
                         if tag == "meta" and attrs.get("name") == "description"]
            if len(summaries) != 1 or not summaries[0]:
                findings.add(("invalid-description", file, "expected one non-empty description"))
            else:
                descriptions[summaries[0]].append(file)
        for tag, attrs in page.elements:
            if tag == "a" and attrs.get("target", "").lower() == "_blank":
                if not {"noopener", "noreferrer"} <= set(attrs.get("rel", "").lower().split()):
                    findings.add(("unsafe-blank", file, attrs.get("href", "")))
            if tag == "img" and not attrs.get("alt", "").strip():
                # Empty alt is legitimate only for explicitly decorative images.
                if attrs.get("role") not in {"presentation", "none"} and attrs.get("aria-hidden") != "true":
                    findings.add(("missing-alt", file, attrs.get("src", "")))
            if tag == "img" and file.startswith("posts/") and previews:
                source = attrs.get("src") or ""
                preview = previews.get(re.split("[?#]", source, 1)[0])
                if preview and (not attrs.get("sizes") or attrs.get("data-original") != source or
                                not preview.issubset(srcset_urls(attrs.get("srcset") or ""))):
                    findings.add(("missing-responsive-image", file, source))
            refs = []
            if (tag == "meta" and attrs.get("property") == "og:image" and attrs.get("content")):
                refs.append((attrs["content"], True))
            if tag in {"a", "link"} and attrs.get("href"):
                refs.append((attrs["href"], tag != "a"))
            if tag in {"img", "script", "iframe", "source", "audio", "video", "embed", "input"} and attrs.get("src"):
                refs.append((attrs["src"], True))
            if tag == "video" and attrs.get("poster"):
                refs.append((attrs["poster"], True))
            if tag == "object" and attrs.get("data"):
                refs.append((attrs["data"], True))
            for attribute in ("srcset", "imagesrcset"):
                if attrs.get(attribute):
                    refs.extend((url, True) for url in srcset_urls(attrs[attribute]))
            for value, resource in refs:
                try:
                    parsed = urlsplit(urljoin(SITE.rstrip("/") + route, value))
                    # urlsplit defers validation of malformed ports until access.
                    parsed.port
                except ValueError:
                    findings.add(("invalid-url", file, value))
                    continue
                if parsed.scheme not in {"http", "https"}:
                    continue
                if parsed.scheme == "http":
                    kind = "http-resource" if resource else "http-link"
                    findings.add((kind, file, value))
                if parsed.hostname not in HOSTS:
                    continue
                path = unquote(parsed.path).lstrip("/")
                candidates = [path, path.rstrip("/") + "/index.html"] if path else ["index.html"]
                target = next((candidate for candidate in candidates if candidate in files), None)
                if target is None:
                    findings.add(("broken-local", file, value))
                elif parsed.fragment and target in pages and unquote(parsed.fragment) not in pages[target].ids:
                    findings.add(("broken-fragment", file, value))
    for kind, values in (("duplicate-title", titles), ("duplicate-description", descriptions)):
        for value, owners in values.items():
            if len(owners) > 1:
                for file in owners:
                    findings.add((kind, file, value))
    allowed = {(e["kind"], e["file"], e["value"]): e["reason"] for e in exceptions}
    if len(allowed) != len(exceptions):
        raise ValueError("Duplicate exception entries are not allowed.")
    if any(kind != "http-link" for kind, _, _ in allowed):
        raise ValueError("Only documented HTTP navigation links may be excepted.")
    if any(not reason.strip() for reason in allowed.values()):
        raise ValueError("Every exception requires a reason.")
    unexpected = sorted(findings - allowed.keys())
    stale = sorted(allowed.keys() - findings)
    return pages, findings, unexpected, stale


def search_enabled(config):
    # AstroPaper defaults to Pagefind. Only an explicit opt-out in the site
    # config can disable this check, never a missing page or missing markup.
    return not re.search(r"^\s*search\s*:\s*false\s*(?:,|$)", config, re.MULTILINE)


def check_search(dist, pages, article_count):
    search = pages.get("search/index.html")
    if not search:
        raise ValueError("Missing search/index.html")
    if not any(tag == "form" and attrs.get("id") == "pagefind-search" and
               attrs.get("data-module") == "/pagefind/pagefind.js" for tag, attrs in search.elements):
        raise ValueError("Missing or misconfigured Pagefind search form")
    if not any(tag == "input" and attrs.get("id") == "search-input" and
               attrs.get("type") == "search" for tag, attrs in search.elements):
        raise ValueError("Missing Pagefind search input")

    root = dist / "pagefind"
    entry = json.loads((root / "pagefind-entry.json").read_text(encoding="utf-8"))
    language = entry.get("languages", {}).get("zh-cn", {})
    count = language.get("page_count")
    if count != article_count:
        raise ValueError(f"Expected {article_count} articles in Chinese search, got {count}")
    metadata = root / f"pagefind.{language.get('hash')}.pf_meta"
    wasm = root / f"wasm.{language.get('wasm') or 'unknown'}.pagefind"
    for asset in (root / "pagefind.js", root / "pagefind-worker.js", wasm, metadata):
        if not asset.is_file() or not asset.stat().st_size:
            raise ValueError(f"Missing or empty Pagefind asset: {asset.name}")

    # Pagefind 1.x embeds chunk names in the compressed language metadata.
    # Verify the referenced files, so stale files cannot mask a missing chunk.
    chunks = set(re.findall(rb"zh-cn_[0-9a-f]+", gzip.decompress(metadata.read_bytes())))
    fragments = list((root / "fragment").glob("zh-cn_*.pf_fragment"))
    indexes = list((root / "index").glob("zh-cn_*.pf_index"))
    filters = list((root / "filter").glob("zh-cn_*.pf_filter"))
    present = {file.stem.encode() for file in fragments + indexes + filters
               if file.is_file() and file.stat().st_size}
    if len(fragments) != article_count or not indexes or chunks != present:
        raise ValueError("Incomplete Pagefind index or article fragments")


def check_discovery(dist, pages, *, require_search=True):
    """Compare generated XML with published HTML, without network access."""
    indexable, articles = set(), set()
    article_dates = {}
    for file, page in pages.items():
        if any(tag == "meta" and attrs.get("name") == "robots" and
               "noindex" in attrs.get("content", "") for tag, attrs in page.elements):
            continue
        route = SITE + file.removesuffix("index.html")
        indexable.add(route)
        if any(tag == "meta" and attrs.get("property") == "og:type" and
               attrs.get("content") == "article" for tag, attrs in page.elements):
            articles.add(route)
            times = {attrs.get("property"): attrs.get("content") for tag, attrs in page.elements
                     if tag == "meta" and attrs.get("property", "").startswith("article:")}
            if not times.get("article:published_time"):
                raise ValueError(f"Missing publication date for {route}")
            article_dates[route] = times.get("article:modified_time") or times["article:published_time"]

    if require_search:
        check_search(dist, pages, len(articles))

    sitemap = []
    for path in dist.glob("sitemap-[0-9]*.xml"):
        for url in ET.parse(path).findall("./{*}url"):
            loc = unquote(url.findtext("{*}loc") or "")
            sitemap.append(loc)
            if loc in articles and url.findtext("{*}lastmod") != article_dates[loc]:
                raise ValueError(f"sitemap lastmod differs from article date for {loc}")
    feed = [unquote(item.findtext("link") or "")
            for item in ET.parse(dist / "rss.xml").findall("./channel/item")]
    for label, expected, entries in (("sitemap", indexable, sitemap), ("rss", articles, feed)):
        actual = set(entries)
        if actual != expected or len(actual) != len(entries):
            raise ValueError(f"{label}: missing {sorted(expected - actual)}, "
                             f"unexpected {sorted(actual - expected)}, "
                             f"duplicates {len(entries) - len(actual)}")
    if (dist / "rss.xml").read_bytes() != (dist / "feed.xml").read_bytes():
        raise ValueError("Legacy feed.xml differs from rss.xml")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--exceptions", type=Path, default=ROOT / "scripts/content-exceptions.json")
    args = parser.parse_args()
    try:
        exceptions = json.loads(args.exceptions.read_text(encoding="utf-8"))
        pages, findings, unexpected, stale = check(args.dist, exceptions)
        config = (ROOT / "astro-paper.config.ts").read_text(encoding="utf-8")
        check_discovery(args.dist, pages, require_search=search_enabled(config))
    except (ValueError, OSError, ET.ParseError) as error:
        print(f"ERROR: {error}")
        return 1
    for kind, file, value in unexpected:
        print(f"ERROR {kind}: {file}: {value}")
    for kind, file, value in stale:
        print(f"STALE exception: {kind}: {file}: {value}")
    print(f"Checked {len(pages)} HTML pages; {len(unexpected)} new issues; "
          f"{len(findings) - len(unexpected)} documented exceptions; {len(stale)} stale exceptions.")
    return int(bool(unexpected or stale))


if __name__ == "__main__":
    raise SystemExit(main())
