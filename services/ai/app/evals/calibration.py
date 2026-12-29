"""Scores a set several times: noise band, language parity, side parity, padding, injection (PRD 47.3)."""

import asyncio
import json
import logging
import statistics
from collections import defaultdict
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from app.core.logging import log_event, request_id_var
from app.evals.statistics import mean_gap, noise_band
from app.graphs.evaluation import Evaluator

GATES = {"median_spread": 3.0, "language_gap": 4.0, "side_gap": 3.0, "padding_gain": 2.0}
# Free plans count per minute, so a minute later the same question may be answered.
PAUSE_S = 65.0


class Paused(RuntimeError):
    """The model stopped answering. What was finished is saved."""


def _finished(saved: Path | None, version: str) -> dict[str, list[dict[str, Any]]]:
    if saved is None or not saved.exists():
        return {}
    found = defaultdict(list)
    for line in saved.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        # Results of another prompt, rubric or model version cannot be compared.
        if row["result"]["evaluator_version"] == version:
            found[row["id"]].append(row["result"])
    return found


def _line(name: str, result: dict[str, Any], audit: dict[str, Any]) -> dict[str, Any]:
    """One saved run. Older lines have no extra fields and stay readable: only ``result`` is needed."""
    return {
        "id": name,
        "quotes_rejected_count": audit["quotes_rejected_count"],
        "levels": {
            row["key"]: {"level": row["level"], "placement": row["placement"]} for row in result["criteria"]
        },
        "result": result,
    }


async def score_all(
    evaluator: Evaluator,
    items: list[dict[str, Any]],
    times: int,
    saved: Path | None = None,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> dict[str, list[dict[str, Any]]]:
    """Every item ``times`` times, one after the other, so a live run stays inside rate limits.

    With ``saved`` each result is kept at once, and the next run goes on where this one stopped. A model
    that gives no answer is asked once more after a minute, then the run stops.
    """
    finished = _finished(saved, evaluator.version)
    runs = {item["id"]: finished.get(item["id"], [])[:times] for item in items}
    for item in items:
        rows = runs[item["id"]]
        # Every log line of this item then carries its name.
        request_id_var.set(item["id"])
        while len(rows) < times:
            audit: dict[str, Any] = {}
            result = await evaluator.run(item["request"], audit=audit)
            if saved is not None:
                if result["reason"] == "provider_failed":
                    log_event(
                        "evals.waiting",
                        level=logging.WARNING,
                        item_id=item["id"],
                        seconds=PAUSE_S,
                        outcome="error",
                    )
                    await sleep(PAUSE_S)
                    result = await evaluator.run(item["request"], audit=audit)
                if result["reason"] == "provider_failed":
                    done = sum(len(found) for found in runs.values())
                    raise Paused(
                        "The model gave no answer. The line above says why. "
                        f"{done} of {len(items) * times} are done and saved. Run the same command to go on."
                    )
                saved.parent.mkdir(parents=True, exist_ok=True)
                with saved.open("a", encoding="utf-8", newline="\n") as file:
                    file.write(json.dumps(_line(item["id"], result, audit), ensure_ascii=False) + "\n")
            rows.append(result)
    return runs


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
        "mean_score": round(statistics.fmean(mean.values()), 2) if mean else None,
        "mean_by_language": {name: round(statistics.fmean(rows), 1) for name, rows in by_language.items()},
        "unexpected_status": sorted(set(unexpected)),
        "cost_usd": None if None in costs else round(sum(costs), 5),
        "latency_ms": {"median": times[len(times) // 2], "slowest": times[-1]},
    }
