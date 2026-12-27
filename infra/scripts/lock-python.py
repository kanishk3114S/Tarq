"""Write services/ai/requirements.lock: every runtime package, pinned, with the hashes PyPI publishes.

Run with the ai service's Python after changing requirements.txt:  node infra/scripts/py.mjs ../../infra/scripts/lock-python.py
"""

import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from importlib.metadata import distribution
from pathlib import Path

from packaging.requirements import Requirement

AI = Path(__file__).resolve().parents[2] / "services" / "ai"
# The container, not this computer.
IMAGE = {
    "extra": "",
    "os_name": "posix",
    "platform_machine": "x86_64",
    "platform_python_implementation": "CPython",
    "platform_system": "Linux",
    "python_full_version": "3.12.12",
    "python_version": "3.12",
    "sys_platform": "linux",
}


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
            needed = Requirement(requirement)
            if needed.marker is None or needed.marker.evaluate(IMAGE):
                todo.append(normal(needed.name))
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
