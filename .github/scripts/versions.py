"""Write the latest release of each project between its markers in a README.

    python3 .github/scripts/versions.py README.md

The markers name the repository:

    <!-- version study:start -->
    <!-- version study:end -->
"""

import json
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

OWNER = "MelkerHaggander"
MARKERS = re.compile(r"(<!-- version ([\w.-]+):start -->\n).*?(\n<!-- version \2:end -->)", re.DOTALL)


def latest_release(repository: str) -> dict:
    for attempt in range(3):
        answer = subprocess.run(
            ["gh", "api", f"repos/{OWNER}/{repository}/releases/latest"], capture_output=True, text=True
        )
        if answer.returncode == 0:
            return json.loads(answer.stdout)
        time.sleep(10 * (attempt + 1))
    raise SystemExit(f"GitHub did not answer about {repository}: {answer.stderr.strip()}")


def line(release: dict) -> str:
    day = datetime.fromisoformat(release["published_at"].replace("Z", "+00:00"))
    return f"Latest version: [{release['tag_name'].lstrip('v')}]({release['html_url']}), {day.day} {day:%B %Y}"


def update(match: re.Match) -> str:
    text = line(latest_release(match[2]))
    print(f"{match[2]}: {text}")
    return match[1] + text + match[3]


def main(path: str) -> None:
    readme = Path(path)
    old = readme.read_text(encoding="utf-8")
    new, count = MARKERS.subn(update, old)
    if count == 0 or count * 2 != old.count("<!-- version "):
        raise SystemExit(f"The version markers in {path} do not come in pairs")
    if new != old:
        readme.write_text(new, encoding="utf-8")
    print("Changed" if new != old else "Already right")


if __name__ == "__main__":
    main(sys.argv[1])
