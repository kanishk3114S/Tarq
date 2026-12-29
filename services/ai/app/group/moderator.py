"""The moderator (PRD 16.1). Fixed lines and the discussion's own words. It is code and never asks a model."""

from collections.abc import Mapping
from typing import Any

from app.prompts import data, fill

LINES = "group/moderator.v1.json"


def _names(agents: Mapping[str, Any]) -> dict[str, str]:
    return {key: agent["name"] for key, agent in agents.items()}


def opening(proposition: str, agents: Mapping[str, Any], language: str) -> str:
    topic = proposition.rstrip(" .!।")
    return fill(data(LINES)[language]["open"], proposition=topic, **_names(agents))


def closing(agents: Mapping[str, Any], language: str) -> str:
    return fill(data(LINES)[language]["close"], **_names(agents))


def invitation(ledger: Mapping[str, Any], agents: Mapping[str, Any], language: str) -> str:
    """One question that is really open: the newest unanswered one, or one about the last claim (GROUP-07)."""
    lines = data(LINES)[language]
    if questions := ledger["open_questions"]:
        newest = questions[-1]
        return fill(lines["question"], name=agents[newest["asked_by"]]["name"], words=newest["text"])
    if claims := [row for row in ledger["agent_claims"] if row["status"] == "open"]:
        newest = claims[-1]
        return fill(lines["claim"], name=agents[newest["by"]]["name"], words=newest["text"])
    return str(lines["nothing"])
