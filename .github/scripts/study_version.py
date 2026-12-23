"""Write the latest Study release between the study-version markers in a README.

    python3 .github/scripts/study_version.py README.md
"""

import json
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

API = "repos/MelkerHaggander/study/releases/latest"
MARKERS = re.compile(r"(<!-- study-version:start -->\n).*?(\n<!-- study-version:end -->)", re.DOTALL)


def latest_release() -> dict:
    for attempt in range(3):
        answer = subprocess.run(["gh", "api", API], capture_output=True, text=True)
        if answer.returncode == 0:
            return json.loads(answer.stdout)
        time.sleep(10 * (attempt + 1))
    raise SystemExit(f"GitHub did not answer: {answer.stderr.strip()}")


def line(release: dict) -> str:
    day = datetime.fromisoformat(release["published_at"].replace("Z", "+00:00"))
    return f"Latest version: [{release['tag_name'].lstrip('v')}]({release['html_url']}), {day.day} {day:%B %Y}"


def main(path: str) -> None:
    readme = Path(path)
    old = readme.read_text(encoding="utf-8")
    text = line(latest_release())
    new, count = MARKERS.subn(lambda m: m[1] + text + m[2], old)
    if count != 1:
        raise SystemExit(f"Expected one pair of study-version markers in {path}, found {count}")
    if new != old:
        readme.write_text(new, encoding="utf-8")
    print("Changed to" if new != old else "Already right:", text)


if __name__ == "__main__":
    main(sys.argv[1])
