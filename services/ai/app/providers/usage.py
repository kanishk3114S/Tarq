"""What one answer of a model cost, in the shape both live streams report it (OBS-04)."""

from collections.abc import Mapping, Sequence
from typing import Any

from app.providers.base import LLMResult


def llm_usage(calls: Sequence[LLMResult], attempts: int, options: Mapping[str, Any]) -> list[dict[str, Any]]:
    """``attempts`` may be more than ``calls``: a failed call was still made, at a price nobody knows."""
    known = [call.cost_usd for call in calls if call.cost_usd is not None]
    total = round(sum(known), 8) if len(known) == attempts else None
    last = calls[-1] if calls else None
    shared = {
        "service": "llm",
        "provider": last.provider if last else options["provider"],
        "model": last.model if last else options["model"],
        "calls": attempts,
    }
    spent = {
        "input_tokens": (sum(call.input_tokens for call in calls), total),
        "output_tokens": (sum(call.output_tokens for call in calls), None if total is None else 0.0),
    }
    return [
        {**shared, "unit": unit, "units": units, "cost_usd": cost} for unit, (units, cost) in spent.items()
    ]
