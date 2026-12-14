"""Block common credential formats before building a public static site.

Never print matched values, excerpts, or links. This is a narrow safety net,
not a substitute for reviewing text, screenshots and other binary assets.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATTERNS = {
    "private key": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    "Vault unseal key": rb"(?:Unseal Key \d+:|vault operator unseal)\s+[A-Za-z0-9+/]{40,}",
    "client secret": rb"(?im)^\s*(?:sso_)?secret:\s*[\"']?[a-zA-Z0-9_-]{32,}\s*[\"']?\s*$",
    "Azure client secret": rb"(?i)\bdns_azure_sp_client_secret\s*=\s*[\"']?[a-z0-9_.~-]{24,}",
    "Kubernetes join token": rb"(?<!\S)--token[= ]+[a-z0-9]{6}\.[a-z0-9]{16}\b",
    # Limit hex matching to kubectl authentication and static token CSV writes.
    # Bare hashes also appear in public commit IDs and image digests.
    "Kubernetes static token": rb"""(?x)
        \bkubectl\b .*? \s --token(?:=|\s+) ["']? [a-fA-F0-9]{20,} (?=["'\s`]|$)
        |
        \becho\s+ ["']? [a-fA-F0-9]{20,},[\w.@-]+,\d+ (?:,[^>\r\n]*)? ["']?
        \s* >>? \s* \S+\.csv\b
    """,
    "Vault token": rb"(?<![\w.])(?:hv[sbr]\.[A-Za-z0-9_-]{20,}|[sb]\.[A-Za-z0-9_-]{24,})\b",
    "GitHub token": rb"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b",
    "Slack token": rb"\bxox[baprs]-[A-Za-z0-9-]{20,}\b",
    "API key": rb"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}\b",
}
RULES = {kind: re.compile(pattern) for kind, pattern in PATTERNS.items()}


def findings(root):
    for directory in ("src/content", "public"):
        for path in sorted((root / directory).rglob("*")):
            if not path.is_file() or path.is_symlink():
                continue
            with path.open("rb") as source:
                for number, line in enumerate(source, start=1):
                    for kind, rule in RULES.items():
                        if rule.search(line):
                            yield f"{path.relative_to(root)}:{number} — possible {kind}"


if __name__ == "__main__":
    errors = list(findings(ROOT))
    if errors:
        print(*errors, sep="\n", file=sys.stderr)
        sys.exit("Remove credentials and use placeholders before publishing.")
