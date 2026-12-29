"""Builds the document Node stores: enough to explain every score and to compute it again (SCORE-06)."""

from collections.abc import Mapping, Sequence
from typing import Any

from app.evaluation.findings import Findings, place_of
from app.evaluation.prepare import Prepared
from app.evaluation.verify import Checked
from app.providers.base import LLMResult
from app.scoring.evaluation import Scored

FAILURES = ("judge_failed", "provider_failed")
MAX_TEXT, MAX_PARTS, MAX_ID = 400, 6, 20


def evaluator_version(
    rubrics: Mapping[str, Any], slots: Mapping[str, Mapping[str, Any]], writer: int | None = None
) -> str:
    """Names everything that can move a score, including the model (TRUST-03)."""
    parts = rubrics["evaluator"]
    written_by = writer or parts["writer_prompt"]
    versions = f"r{rubrics['version']}.j{parts['judge_prompt']}.w{written_by}.s{parts['scoring']}"
    return f"{versions}.{slots['judge']['model']}"


def _base(
    version: str,
    request: Mapping[str, Any],
    prepared: Prepared,
    calls: Sequence[LLMResult],
    attempts: int,
    latency_ms: int,
) -> dict[str, Any]:
    costs = [call.cost_usd for call in calls if call.cost_usd is not None]
    return {
        "schema_version": 1,
        "status": "scored",
        "reason": None,
        "evaluator_version": version,
        "mode": request["mode"],
        "language": request["language"],
        "user_words": prepared.user_words,
        "edited_ratio": prepared.edited_ratio,
        "labels": [],
        "overall": None,
        "level_name": None,
        "counts_in_trends": False,
        "criteria": [],
        "report": None,
        "injection_suspected": False,
        "usage": {
            "llm_calls": attempts,
            "input_tokens": sum(call.input_tokens for call in calls),
            "output_tokens": sum(call.output_tokens for call in calls),
            "cost_usd": round(sum(costs), 8) if len(costs) == len(calls) else None,
            "latency_ms": latency_ms,
        },
    }


def _units(checked: Checked, prepared: Prepared) -> list[dict[str, Any]]:
    """What the argument map is drawn from (MAP-01). Every unit has a place in the person's own words."""

    def short(texts: Sequence[str]) -> list[str]:
        return [text.strip()[:MAX_TEXT] for text in texts if text.strip()][:MAX_PARTS]

    return [
        {
            "id": unit["id"],
            "type": unit["type"],
            "role": unit["role"],
            "text": (unit["text"].strip() or place["text"])[:MAX_TEXT],
            "strength": unit["strength"],
            "quote": place,
            **{key: short(unit[key]) for key in ("reasons", "evidence", "assumptions")},
        }
        for unit in checked.units
        if 0 < len(unit["id"]) <= MAX_ID
        for place in (place_of(unit, prepared),)
    ]


def not_scored(*, reason: str, **common: Any) -> dict[str, Any]:  # noqa: ANN401
    """A refusal or a failure. It carries no level, so nobody can mistake it for a low score."""
    status = "failed" if reason in FAILURES else "not_scored"
    return {**_base(**common), "status": status, "reason": reason}


def scored(
    *,
    criteria: Sequence[Mapping[str, Any]],
    checked: Checked,
    score: Scored,
    findings: Findings,
    wording: Mapping[str, Any],
    from_template: bool,
    **common: Any,  # noqa: ANN401
) -> dict[str, Any]:
    names = {item["key"]: item["name"] for item in criteria}
    improvements = {item["key"]: item["text"] for item in wording["improvements"]}
    weak_words = {item["unit_id"]: item for item in wording["weakest"]}
    rows = []
    for item in score.criteria:
        found = checked.criteria.get(item.key)
        rows.append(
            {
                "key": item.key,
                "name": names[item.key],
                "weight": item.weight,
                "skill": item.skill,
                "level": item.level,
                "placement": item.placement,
                "score": item.score,
                "level_name": item.level_name,
                "absence": found is not None and found["absence"],
                "reason": None if found is None else found["reason"],
                "quotes": [] if found is None else found["quotes"],
                "improvement": improvements.get(item.key),
            }
        )
    report = {
        "verdict": wording["verdict"],
        "next_step": {"criterion": findings.work_on.key, "instruction": wording["next_step"]},
        "strongest": None
        if findings.strongest is None
        else {**findings.strongest, "why_it_worked": wording["strongest_reason"]},
        "weakest": [
            {
                "unit_id": item["unit_id"],
                "quote": item["quote"],
                "criterion": item["criterion"],
                "weakness_type": item["weakness_type"],
                "weakness": weak_words[item["unit_id"]]["weakness"],
                "why_it_matters": weak_words[item["unit_id"]]["why_it_matters"],
                "stronger_version": weak_words[item["unit_id"]]["stronger_version"],
                "label": "AI suggestion",
            }
            for item in findings.weakest
        ],
        "missing_perspectives": checked.missing_perspectives,
        "missed_counterarguments": checked.missed_counterarguments,
        "needs_support": list(findings.needs_support),
        "reasoning_slips": checked.fallacies,
        "wording": "template" if from_template else "written",
    }
    return {
        **_base(**common),
        "labels": list(score.labels),
        "overall": score.overall,
        "level_name": score.level_name,
        "counts_in_trends": score.counts_in_trends,
        "criteria": rows,
        "report": report,
        "injection_suspected": checked.injection_suspected,
        "argument_units": _units(checked, common["prepared"]),
        **({"turn_tags": checked.turn_tags} if checked.turn_tags else {}),
    }
