"""One small question to the judge: a repaired argument (REPAIR-02), or fairness to the other side (PRD 23.3).

No answer here touches a score. Both ask the judge's model, so levels mean the same as in reports.
"""

import json
import logging
import time
from collections.abc import Mapping, Sequence
from typing import Any

from app.core.contracts import contract_issues, contract_schema
from app.core.errors import AppError
from app.core.logging import log_event
from app.core.text import find_quote, normalise
from app.evaluation.prepare import prepare
from app.evaluation.requests import anchors_for
from app.evaluation.result import evaluator_version
from app.evaluation.safety import needs_help
from app.evaluation.wording import TEMPLATE
from app.prompts import data, render
from app.providers.base import LLMProvider, LLMRequest, LLMResult, ProviderError

SLOT = "judge"
MAX_TRIES = 2
MAX_OUTPUT_TOKENS = 900


def _language(language: str) -> str:
    name: str = data(TEMPLATE)["language_names"][language]
    return name


class SecondLook:
    """Asks once, checks the answer, and asks once more when it cannot be read."""

    def __init__(
        self, llm: LLMProvider, slots: Mapping[str, Mapping[str, Any]], rubrics: Mapping[str, Any]
    ) -> None:
        self._llm, self._options, self._rubrics = llm, slots[SLOT], rubrics
        self._version = evaluator_version(rubrics, slots)

    async def _ask(
        self, contract: str, system: str, body: Mapping[str, Any]
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        request = LLMRequest(
            slot=SLOT,
            system=system,
            user=json.dumps(body, ensure_ascii=False),
            max_output_tokens=min(MAX_OUTPUT_TOKENS, self._options["max_output_tokens"]),
            temperature=self._options["temperature"],
            json_schema=contract_schema(contract),
        )
        started, calls = time.monotonic(), []
        for attempt in range(MAX_TRIES):
            try:
                answer = await self._llm.generate(request)
            except ProviderError as error:
                log_event("judge.again_failed", level=logging.WARNING, kind=error.kind, outcome="error")
                if error.kind == "malformed" and attempt + 1 < MAX_TRIES:
                    continue
                raise AppError("LLM_FAILED", "This could not be assessed.", retryable=True) from None
            calls.append(answer)
            try:
                value: dict[str, Any] = json.loads(answer.text)
            except ValueError:
                continue
            if not (issues := contract_issues(contract, value)):
                return value, _usage(calls, started, attempts=attempt + 1)
            log_event(
                "model.malformed", level=logging.WARNING, slot=SLOT, issues=issues[:5], outcome="malformed"
            )
        raise AppError("LLM_FAILED", "This could not be assessed.", retryable=True)

    async def repair(self, request: Mapping[str, Any]) -> dict[str, Any]:
        """Two levels on the one criterion that was asked about, with the anchors of the report."""
        criteria = [
            item for item in self._rubrics["modes"][request["mode"]] if item["key"] == request["criterion"]
        ]
        if not criteria:
            raise AppError("VALIDATION_ERROR", "That criterion is not in this mode.")
        result = {"schema_version": 1, "evaluator_version": self._version}
        if needs_help(request["attempt"]):
            return {
                **result,
                "status": "refused",
                "reason": "safety_stop",
                "level_before": None,
                "level_after": None,
                "comment": None,
                "usage": _usage([], time.monotonic()),
            }
        system = render(
            "judge/attempt.v1.md",
            anchors=anchors_for(request["mode"], criteria),
            language_name=_language(request["language"]),
        )
        known = request["before_level"]
        body = {
            "proposition": request["proposition"],
            "user_side": request["position"],
            "criterion": request["criterion"],
            "first": request["quote"],
            "now": request["attempt"],
            **({} if known is None else {"before_level": known}),
        }
        value, usage = await self._ask("repair-output", system, body)
        before = value["before_level"] if known is None else known
        after = value["after_level"]
        # The same words cannot be better than they were, and an order to the judge earns nothing.
        if normalise(request["attempt"]) == normalise(request["quote"]) or value["injection_suspected"]:
            after = min(before, after)
        return {
            **result,
            "status": "judged",
            "reason": None,
            "level_before": before,
            "level_after": after,
            "comment": value["change"],
            "usage": usage,
        }

    async def fairness(self, request: Mapping[str, Any]) -> dict[str, Any]:
        """How the person treated what they once said themselves. A point without a real quote is left out."""
        prepared = prepare(request["turns"])
        said = {item.id: item for item in prepared.segments if item.is_user}
        body = {
            "proposition": request["proposition"],
            "user_side": request["position"],
            "earlier": request["earlier"],
            "segments": [{"id": item.id, "text": item.text} for item in said.values()],
        }
        system = render("judge/fairness.v1.md", language_name=_language(request["language"]))
        value, usage = await self._ask("fairness-output", system, body)
        answers = {point["id"]: point for point in value["points"]}
        points = []
        for item in request["earlier"]:
            point = answers.get(item["id"])
            if point is None:
                continue
            quote = None
            if point["treatment"] != "missed":
                place = said.get((point["quote"] or {}).get("segment_id", ""))
                found = find_quote(point["quote"]["text"], place.text) if place and point["quote"] else None
                if place is None or found is None:
                    continue
                quote = {
                    "segment_id": place.id,
                    "text": found,
                    "turn_id": place.turn_id,
                    "start_ms": place.start_ms,
                    "end_ms": place.end_ms,
                }
            points.append(
                {
                    "id": item["id"],
                    "treatment": point["treatment"],
                    "quote": quote,
                    "note": point["note"],
                }
            )
        return {"schema_version": 1, "points": points, "usage": usage}


def _usage(calls: Sequence[LLMResult], started: float, *, attempts: int | None = None) -> dict[str, Any]:
    counted = len(calls) if attempts is None else attempts
    costs = [call.cost_usd for call in calls if call.cost_usd is not None]
    return {
        "llm_calls": counted,
        "input_tokens": sum(call.input_tokens for call in calls),
        "output_tokens": sum(call.output_tokens for call in calls),
        "cost_usd": round(sum(costs), 8) if len(costs) == counted else None,
        "latency_ms": int((time.monotonic() - started) * 1000),
    }
