"""Picks what the report talks about. Code decides, so wording can never change the order (EVAL-04)."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from app.evaluation.prepare import Prepared
from app.evaluation.verify import Checked
from app.scoring.evaluation import CriterionScore

CLAIMS = ("position", "claim", "conclusion")
MAX_UNSUPPORTED = 5


@dataclass(frozen=True, slots=True)
class Findings:
    work_on: CriterionScore
    strongest: dict[str, Any] | None
    weakest: tuple[dict[str, Any], ...]
    needs_support: tuple[dict[str, Any], ...]


def place_of(unit: dict[str, Any], prepared: Prepared) -> dict[str, Any]:
    segment = prepared.by_id[unit["segment_ids"][0]]
    return {
        "segment_id": segment.id,
        "text": segment.text,
        "turn_id": segment.turn_id,
        "start_ms": segment.start_ms,
        "end_ms": segment.end_ms,
    }


def find(checked: Checked, scores: Sequence[CriterionScore], prepared: Prepared) -> Findings:
    order = {segment.id: index for index, segment in enumerate(prepared.segments)}

    def rank(unit: dict[str, Any]) -> tuple[int, int]:
        return (0 if unit["role"] == "main" else 1, order[unit["segment_ids"][0]])

    units = {unit["id"]: unit for unit in checked.units}
    best = min(checked.units, key=lambda unit: (-unit["strength"], *rank(unit)), default=None)
    weak = {item["unit_id"]: item for item in reversed(checked.weak_units)}
    weakest = sorted(
        (item for name, item in weak.items() if best is None or name != best["id"]),
        key=lambda item: (units[item["unit_id"]]["strength"], *rank(units[item["unit_id"]])),
    )[:3]
    unsupported = [unit for unit in checked.units if unit["type"] in CLAIMS and not unit["evidence"]]
    valid = [item for item in scores if item.score is not None]
    return Findings(
        work_on=min(valid, key=lambda item: (item.score or 0, -item.weight)),
        strongest=None
        if best is None or best["strength"] < 1
        else {"unit_id": best["id"], "quote": place_of(best, prepared)},
        weakest=tuple({**item, "quote": place_of(units[item["unit_id"]], prepared)} for item in weakest),
        needs_support=tuple(
            {"unit_id": unit["id"], "quote": place_of(unit, prepared)}
            for unit in sorted(unsupported, key=rank)[:MAX_UNSUPPORTED]
        ),
    )
