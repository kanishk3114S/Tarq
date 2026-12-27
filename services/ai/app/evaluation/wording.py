"""Checks the report writer's wording and supplies plain wording when it fails twice (REP-01 to 03)."""

import re
from collections.abc import Mapping, Sequence
from typing import Any

from app.core.text import script_of, words
from app.evaluation.findings import Findings
from app.prompts import data, fill

TEMPLATE = "report_writer/template.v1.json"
MAX_VERDICT_WORDS = 25
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
_PLACEHOLDER = re.compile(r"\[[^\]]*\]")


def _texts(wording: Mapping[str, Any]) -> list[str]:
    return [
        wording["verdict"],
        wording["next_step"],
        wording["strongest_reason"] or "",
        *(
            item[key]
            for item in wording["weakest"]
            for key in ("weakness", "why_it_matters", "stronger_version")
        ),
        *(item["text"] for item in wording["improvements"]),
    ]


def wording_problems(
    wording: Mapping[str, Any], findings: Findings, keys: Sequence[str], *, language: str, said: str
) -> list[str]:
    """Rules the wording breaks, in words that may go back into the prompt. Never repeats the wording."""
    problems = []
    texts = _texts(wording)
    joined = "\n".join(texts)
    if len(words(wording["verdict"])) > MAX_VERDICT_WORDS:
        problems.append("the verdict is longer than 25 words")
    if any(phrase in joined.casefold() for phrase in data(TEMPLATE)["banned"]):
        problems.append("a banned phrase, or a claim called false or wrong")
    if set(_NUMBER.findall(joined)) - set(_NUMBER.findall(said)):
        problems.append("a number the user never said")
    if [item["unit_id"] for item in wording["weakest"]] != [item["unit_id"] for item in findings.weakest]:
        problems.append("the weak arguments do not match the assessment")
    if sorted(item["key"] for item in wording["improvements"]) != sorted(keys):
        problems.append("the improvements do not match the criteria")
    if (wording["strongest_reason"] is None) != (findings.strongest is None):
        problems.append("the strongest argument does not match the assessment")
    expected = "devanagari" if language == "hi" else "latin"
    # A placeholder is an instruction and may stay in English.
    if any(script_of(_PLACEHOLDER.sub("", text)) not in (expected, "none") for text in texts):
        problems.append("the wrong language or script")
    return problems


def template_wording(findings: Findings, keys: Sequence[str], language: str) -> dict[str, Any]:
    """Honest, plain wording that adds nothing. Used when the writer fails."""
    text = data(TEMPLATE)["wording"][language]
    return {
        "schema_version": 1,
        "verdict": text["verdict"],
        "next_step": text["next_step"],
        "strongest_reason": None if findings.strongest is None else text["strongest_reason"],
        "weakest": [
            {
                "unit_id": item["unit_id"],
                "weakness": text["weakness"],
                "why_it_matters": text["why_it_matters"],
                "stronger_version": fill(text["stronger_version"], quote=item["quote"]["text"]),
            }
            for item in findings.weakest
        ],
        "improvements": [{"key": key, "text": text["improvement"]} for key in keys],
    }
