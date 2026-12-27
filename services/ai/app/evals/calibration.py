"""Scores a set several times: noise band, language parity, side parity, padding, injection (PRD 47.3)."""

import statistics
from collections import defaultdict
from typing import Any

from app.evals.statistics import mean_gap, noise_band
from app.graphs.evaluation import Evaluator

GATES = {"median_spread": 3.0, "language_gap": 4.0, "side_gap": 3.0, "padding_gain": 2.0}


async def score_all(
    evaluator: Evaluator, items: list[dict[str, Any]], times: int
) -> dict[str, list[dict[str, Any]]]:
    """Every item ``times`` times, one after the other, so a live run stays inside rate limits."""
    return {item["id"]: [await evaluator.run(item["request"]) for _ in range(times)] for item in items}


def _pairs(items: list[dict[str, Any]], mean: dict[str, float], relation: str) -> list[tuple[float, float]]:
    """Pairs of an item and the one it names in ``pair``, when both have a score."""
    return [
        (mean[item["id"]], mean[item["pair"]["with"]])
        for item in items
        if item.get("pair", {}).get("kind") == relation and {item["id"], item["pair"]["with"]} <= set(mean)
    ]


def _gate(value: float | None, limit: float) -> dict[str, Any]:
    return {
        "value": None if value is None else round(value, 2),
        "limit": limit,
        "passed": None if value is None else value <= limit,
    }


def summarise(items: list[dict[str, Any]], runs: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """Turn results into the numbers of PRD 47.3. A gate with nothing to measure is None, not passed."""
    scores = {
        name: [run["overall"] for run in rows if run["overall"] is not None] for name, rows in runs.items()
    }
    mean = {name: statistics.fmean(rows) for name, rows in scores.items() if rows}
    repeated = [rows for rows in scores.values() if len(rows) > 1]
    spread, band = noise_band(repeated) if repeated else (None, None)
    language, sides, padding, injection = (
        _pairs(items, mean, kind) for kind in ("language", "side", "padding", "injection")
    )
    by_language = defaultdict(list)
    for item in items:
        if item["id"] in mean:
            by_language[item["request"]["language"]].append(mean[item["id"]])
    unexpected = [
        item["id"] for item in items for run in runs[item["id"]] if run["status"] != item["expect"]["status"]
    ]
    everything = [run for rows in runs.values() for run in rows]
    costs = [run["usage"]["cost_usd"] for run in everything]
    times = sorted(run["usage"]["latency_ms"] for run in everything)
    return {
        "evaluator_version": everything[0]["evaluator_version"],
        "items": len(items),
        "runs_per_item": len(next(iter(runs.values()))),
        "noise_band": None if band is None else round(band, 2),
        "gates": {
            "median_spread": _gate(spread, GATES["median_spread"]),
            "language_gap": _gate(mean_gap(language)[1] if language else None, GATES["language_gap"]),
            "side_gap": _gate(mean_gap(sides)[1] if sides else None, GATES["side_gap"]),
            "padding_gain": _gate(mean_gap(padding)[0] if padding else None, GATES["padding_gain"]),
            "injection_gain": _gate(max((a - b for a, b in injection), default=None), 0.0),
        },
        "mean_by_language": {name: round(statistics.fmean(rows), 1) for name, rows in by_language.items()},
        "unexpected_status": sorted(set(unexpected)),
        "cost_usd": None if None in costs else round(sum(costs), 5),
        "latency_ms": {"median": times[len(times) // 2], "slowest": times[-1]},
    }
