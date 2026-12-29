"""Product configuration shared with Node (PRD 58.3)."""

import json
from pathlib import Path
from typing import Any

from app.core.config import ConfigError
from app.core.contracts import contract_issues
from app.core.paths import PRODUCT_CONFIG_DIR

WEIGHT_TOTAL = 100


def rubric_problems(rubrics: dict[str, Any]) -> list[str]:
    """Weights must total exactly 100 in every mode, and no criterion may repeat."""
    problems = []
    evaluator = rubrics["evaluator"]
    if evaluator["writer_prompt"] not in evaluator["writer_prompts"]:
        problems.append("config/rubrics.json: writer_prompt is not one of writer_prompts")
    for mode, criteria in rubrics["modes"].items():
        total = sum(criterion["weight"] for criterion in criteria)
        if total != WEIGHT_TOTAL:
            problems.append(f"config/rubrics.json: {mode} weights total {total}, expected {WEIGHT_TOTAL}")
        if len({criterion["key"] for criterion in criteria}) != len(criteria):
            problems.append(f"config/rubrics.json: {mode} repeats a criterion")
    return problems


def load_checked(path: Path, contract: str) -> dict[str, Any]:
    """Read one configuration file and check its shape."""
    try:
        value: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ConfigError([f"{path.name} cannot be read: {type(error).__name__}"]) from None
    if issues := contract_issues(contract, value):
        raise ConfigError([f"{path.name}: {item['field'] or '(root)'} {item['issue']}" for item in issues])
    return value


def load_rubrics(directory: Path = PRODUCT_CONFIG_DIR) -> dict[str, Any]:
    """Load the scoring rubrics, or refuse to start."""
    rubrics = load_checked(directory / "rubrics.json", "config/rubrics")
    if problems := rubric_problems(rubrics):
        raise ConfigError(problems)
    return rubrics
