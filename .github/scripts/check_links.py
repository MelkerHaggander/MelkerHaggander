"""Check every link and picture in the README.

    python3 .github/scripts/check_links.py README.md

On main (SYNC_ISSUE=true) dead links go into one issue. The issue is updated on the next run and closed when all
links work again. Everywhere else the run fails instead.
"""

import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

TITLE = "Dead links in the README"
SKIP = ("mailto:", "#", "https://www.linkedin.com/")  # LinkedIn blocks every robot
REFUSED = {401, 403, 429, 999}  # the site answers but does not let robots in, so the link is not dead
LINK = re.compile(r"\]\((\S+?)\)|(?:href|src|srcset)=\"([^\"]+)\"")
WAIT = float(os.environ.get("RETRY_SECONDS", "15"))


def links(readme: Path) -> list[str]:
    found = (a or b for a, b in LINK.findall(readme.read_text(encoding="utf-8")))
    return sorted({link for link in found if not link.startswith(SKIP)})


def problem(link: str, folder: Path) -> str | None:
    """Why a link is dead, or None if it works."""
    if not link.startswith(("http://", "https://")):
        return None if (folder / link.split("#")[0]).is_file() else "the file is missing"
    request = urllib.request.Request(link, headers={"User-Agent": "Mozilla/5.0 (compatible; link check)"})
    reason = None
    for attempt in range(3):
        if attempt:
            time.sleep(WAIT * attempt)
        try:
            with urllib.request.urlopen(request, timeout=20):
                return None
        except urllib.error.HTTPError as error:
            if error.code in REFUSED:
                return None
            reason = f"answers with {error.code}"
            if error.code in (404, 410):
                return reason
        except OSError as error:
            reason = f"does not answer ({getattr(error, 'reason', error)})"
    return reason


def gh(*arguments: str) -> str:
    return subprocess.run(["gh", *arguments], check=True, capture_output=True, text=True).stdout.strip()


def sync_issue(dead: list[str]) -> None:
    number = gh("issue", "list", "--state", "open", "--limit", "100", "--json", "number,title",
                "--jq", f'[.[] | select(.title == "{TITLE}")][0].number // empty')
    body = "These links in the README do not work:\n\n" + "\n".join(dead) + "\n\nThis issue closes itself when they do."
    if dead and number:
        gh("issue", "edit", number, "--body", body)
    elif dead:
        gh("issue", "create", "--title", TITLE, "--body", body)
    elif number:
        gh("issue", "close", number, "--comment", "All links work again.")


def main(path: str) -> None:
    readme = Path(path)
    todo = links(readme)
    with ThreadPoolExecutor(8) as pool:
        results = list(zip(todo, pool.map(lambda link: problem(link, readme.parent), todo)))
    for link, reason in results:
        print(f"{'DEAD' if reason else 'ok  '}  {link}{f'  {reason}' if reason else ''}")
    dead = [f"- {link}: {reason}" for link, reason in results if reason]
    print(f"{len(todo)} links, {len(dead)} dead")
    if os.environ.get("SYNC_ISSUE") == "true":
        sync_issue(dead)
    elif dead:
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[1])
