"""Write services/ai/requirements.lock: every runtime package, pinned, with the hashes PyPI publishes.

Run with the ai service's Python after changing requirements.txt:  node infra/scripts/py.mjs ../../infra/scripts/lock-python.py
"""

import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from importlib.metadata import distribution
from pathlib import Path

AI = Path(__file__).resolve().parents[2] / "services" / "ai"


def normal(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def tree(names: list[str]) -> set[str]:
    """Follow requirements that apply without extras."""
    seen: set[str] = set()
    todo = [normal(name) for name in names]
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        seen.add(name)
        for requirement in distribution(name).requires or []:
            marker = requirement.partition(";")[2]
            if "extra ==" in marker or "python_version <" in marker or "python_full_version <" in marker:
                continue
            # Only needed on Windows, and the image is Linux.
            if "win32" in marker or "Windows" in marker:
                continue
            todo.append(normal(re.match(r"[\w.-]+", requirement)[0]))  # type: ignore[index]
    return seen


def entry(name: str) -> str:
    version = distribution(name).version
    with urllib.request.urlopen(f"https://pypi.org/pypi/{name}/{version}/json", timeout=20) as reply:  # noqa: S310
        files = json.load(reply)["urls"]
    hashes = sorted(file["digests"]["sha256"] for file in files)
    return " \\\n".join([f"{name}=={version}", *(f"    --hash=sha256:{value}" for value in hashes)])


direct = [
    re.match(r"[\w.-]+", line)[0]  # type: ignore[index]
    for line in (AI / "requirements.txt").read_text().splitlines()
    if line and not line.startswith("#")
]
with ThreadPoolExecutor(8) as pool:
    entries = list(pool.map(entry, sorted(tree(direct))))
header = "# Made by infra/scripts/lock-python.py. Do not edit by hand.\n"
(AI / "requirements.lock").write_text(header + "\n".join(entries) + "\n", newline="\n")
print(f"{len(entries)} packages locked")
