"""Reads the versioned evaluation sets (PRD 47.1)."""

import json
from pathlib import Path
from typing import Any

from app.core.contracts import contract_issues

FOLDER = Path(__file__).parent / "datasets"


def read_dataset(path: Path) -> list[dict[str, Any]]:
    """One JSON object per line. Every item must be a request the evaluator accepts."""
    items = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        item = json.loads(line)
        if issues := contract_issues("evaluation-request", item["request"]):
            raise ValueError(f"{path.name} line {number}: {issues[0]['field']} {issues[0]['issue']}")
        items.append(item)
    if len({item["id"] for item in items}) != len(items):
        raise ValueError(f"{path.name} repeats an id")
    return items


def starter() -> Path:
    return FOLDER / "starter.v1.jsonl"
