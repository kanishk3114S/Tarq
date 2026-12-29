"""Checks what the judge claims against what the user said (PRD A.1, EVAL-03, GSCORE-03)."""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.core.text import find_quote, normalise
from app.evaluation.prepare import Prepared
from app.prompts import data

QUOTE_NEEDED_FROM = 2
ABSENCE_UP_TO = 1
# GSCORE-01: what these measure is something new, so words that only agree are no evidence for them.
NEEDS_MORE_THAN_AGREEMENT = ("contribution", "new_perspectives")
MIN_NEW_WORDS = 3


@dataclass(slots=True)
class Checked:
    """``criteria`` holds only what passed. ``problems`` says why a criterion is missing from it."""

    criteria: dict[str, dict[str, Any]] = field(default_factory=dict)
    problems: dict[str, str] = field(default_factory=dict)
    units: list[dict[str, Any]] = field(default_factory=list)
    weak_units: list[dict[str, Any]] = field(default_factory=list)
    fallacies: list[dict[str, Any]] = field(default_factory=list)
    missing_perspectives: list[str] = field(default_factory=list)
    missed_counterarguments: list[str] = field(default_factory=list)
    position_flipped: bool = False
    injection_suspected: bool = False
    turn_tags: list[dict[str, Any]] = field(default_factory=list)
    # Quotes the judge gave that the user did not say there. A number for calibration, never part of a report.
    quotes_rejected: int = 0


def verified_quote(prepared: Prepared, segment_id: str, text: str) -> dict[str, Any] | None:
    """The user's real words with their place, or None if they were not said there by the user."""
    segment = prepared.by_id.get(segment_id)
    if segment is None or not segment.is_user:
        return None
    found = find_quote(text, segment.text)
    if found is None:
        return None
    return {
        "segment_id": segment.id,
        "text": found,
        "turn_id": segment.turn_id,
        "start_ms": segment.start_ms,
        "end_ms": segment.end_ms,
    }


def only_agrees(text: str) -> bool:
    """ "Yes, I fully agree with Axiom" brings nothing. "I agree, because rent went up" does."""
    agreeing = data("judge/agreeing.v1.json")["words"]
    return sum(word not in agreeing for word in normalise(text).split()) < MIN_NEW_WORDS


def _criterion(raw: Mapping[str, Any], prepared: Prepared) -> tuple[dict[str, Any] | None, str]:
    quotes = [
        quote
        for item in raw["quotes"]
        if (quote := verified_quote(prepared, item["segment_id"], item["text"])) is not None
    ]
    absent = bool(raw.get("absence", False))
    if raw["level"] >= QUOTE_NEEDED_FROM and not quotes:
        return None, "no quote was copied exactly from a USER segment"
    is_about_new_points = raw["key"] in NEEDS_MORE_THAN_AGREEMENT and raw["level"] >= QUOTE_NEEDED_FROM
    if is_about_new_points and all(only_agrees(quote["text"]) for quote in quotes):
        return None, "agreeing is not a contribution: quote a new point, or give level 0 or 1"
    if absent and raw["level"] > ABSENCE_UP_TO:
        return None, "absence is only possible at levels 0 and 1"
    return {**raw, "quotes": quotes, "absence": absent}, ""


def check_judgement(output: Mapping[str, Any], prepared: Prepared, keys: Sequence[str]) -> Checked:
    """Keep what can be proven. ``output`` already matches the judge-output contract."""
    checked = Checked()
    counts = Counter(item["key"] for item in output["criteria"])
    by_key = {item["key"]: item for item in output["criteria"]}
    for key in keys:
        if counts[key] != 1:
            checked.problems[key] = "it must appear exactly once"
            continue
        criterion, problem = _criterion(by_key[key], prepared)
        given = by_key[key]["quotes"]
        found = [verified_quote(prepared, item["segment_id"], item["text"]) for item in given]
        checked.quotes_rejected += found.count(None)
        if criterion is None:
            checked.problems[key] = problem
        else:
            checked.criteria[key] = criterion

    own = {segment.id for segment in prepared.segments if segment.is_user}
    seen: set[str] = set()
    for unit in output["argument_units"]:
        places = [name for name in unit["segment_ids"] if name in own]
        if places and unit["id"] not in seen:
            seen.add(unit["id"])
            checked.units.append({**unit, "segment_ids": places})
    checked.weak_units = [
        item for item in output["weak_units"] if item["unit_id"] in seen and item["criterion"] in keys
    ]
    for item in output["fallacies"]:
        quote = verified_quote(prepared, item["segment_id"], item["quote"])
        checked.quotes_rejected += quote is None
        if quote is not None and item["confidence"] != "low":
            checked.fallacies.append(
                {"type": item["type"], "quote": quote, "explanation": item["explanation"]}
            )
    turns = {segment.turn_id for segment in prepared.segments if segment.is_user}
    for item in output.get("turn_tags", []):
        if item["turn_id"] in turns:
            turns.remove(item["turn_id"])
            checked.turn_tags.append(dict(item))
    checked.missing_perspectives = [text for text in output["missing_perspectives"] if text.strip()]
    checked.missed_counterarguments = [text for text in output["missed_counterarguments"] if text.strip()]
    checked.position_flipped = bool(output["position_flipped"])
    checked.injection_suspected = bool(output["injection_suspected"])
    return checked


def merge_repair(first: Checked, second: Checked) -> Checked:
    """Take repaired criteria only where the first answer failed, so a repair cannot rejudge the rest."""
    first.criteria.update({key: second.criteria[key] for key in first.problems if key in second.criteria})
    first.problems = {key: text for key, text in first.problems.items() if key not in second.criteria}
    first.quotes_rejected += second.quotes_rejected
    return first
