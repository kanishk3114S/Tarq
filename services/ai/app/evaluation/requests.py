"""Builds what the models see. Everything a user said travels as JSON data in the user message (PROMPT-03)."""

import json
from collections.abc import Mapping, Sequence
from typing import Any

from app.evaluation.findings import Findings
from app.evaluation.prepare import Prepared
from app.evaluation.verify import Checked
from app.evaluation.wording import TEMPLATE
from app.prompts import data, render

ANCHORS = "judge/anchors.v1.json"


def anchors_for(mode: str, criteria: Sequence[Mapping[str, Any]]) -> str:
    table = data(ANCHORS)
    lines = []
    for item in criteria:
        levels = table["modes"][mode].get(item["key"]) or table["skills"][item["skill"]]
        parts = [f"{level} = {text}" for level, text in zip((1, 3, 5), levels, strict=True) if text]
        lines.append(f"- {item['key']} ({item['name']}): " + "; ".join(parts))
    return "\n".join([*lines, table["notes"][mode]])


def judge_messages(
    request: Mapping[str, Any],
    prepared: Prepared,
    criteria: Sequence[Mapping[str, Any]],
    problems: Mapping[str, str] | None = None,
) -> tuple[str, str]:
    """System and user message. ``problems`` turns it into the one repair that is allowed (EVAL-01)."""
    system = render("judge/assess.v1.md", anchors=anchors_for(request["mode"], criteria))
    body: dict[str, Any] = {
        "proposition": request["proposition"],
        "user_side": request["position"],
        "language": request["language"],
        "criteria": [item["key"] for item in criteria],
        "segments": [
            {"id": item.id, "speaker": "USER" if item.is_user else "CONTEXT", "text": item.text}
            for item in prepared.segments
        ],
    }
    if request["mode"] == "duo":
        # Another system prompt for DUO only, so scores of the other modes stay comparable.
        system = render("judge/turn_tags.v1.md", assess=system)
        body["tag_turns"] = user_turns(prepared)
    if problems is not None:
        system = render("judge/repair.v1.md", assess=system)
        body["repair"] = dict(problems)
    return system, json.dumps(body, ensure_ascii=False)


def user_turns(prepared: Prepared) -> list[str]:
    """Ids of the person's turns, in order."""
    return list(dict.fromkeys(item.turn_id for item in prepared.segments if item.is_user))


def writer_messages(
    request: Mapping[str, Any],
    checked: Checked,
    findings: Findings,
    keys: Sequence[str],
    problems: Sequence[str] = (),
    *,
    prompt: int,
) -> tuple[str, str]:
    system = render(
        f"report_writer/write.v{prompt}.md",
        language_name=data(TEMPLATE)["language_names"][request["language"]],
    )
    if problems:
        system = render(f"report_writer/rewrite.v{prompt}.md", write=system, problems="; ".join(problems))
    body = {
        "proposition": request["proposition"],
        "user_side": request["position"],
        "language": request["language"],
        "work_on": findings.work_on.key,
        "criteria": [
            {
                "key": key,
                "level": checked.criteria[key]["level"],
                "reason": checked.criteria[key]["reason"],
                "quotes": [quote["text"] for quote in checked.criteria[key]["quotes"]],
            }
            for key in keys
        ],
        "strongest": None
        if findings.strongest is None
        else {"unit_id": findings.strongest["unit_id"], "quote": findings.strongest["quote"]["text"]},
        "weakest": [
            {
                "unit_id": item["unit_id"],
                "weakness_type": item["weakness_type"],
                "quote": item["quote"]["text"],
            }
            for item in findings.weakest
        ],
    }
    return system, json.dumps(body, ensure_ascii=False)
