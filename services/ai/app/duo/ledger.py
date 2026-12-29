"""What was claimed, asked and settled (PRD 44.1). Plain code decides what stays, never the model."""

from collections.abc import Mapping
from typing import Any

from app.core.contracts import contract_issues

MAX_CLAIMS, MAX_QUESTIONS, MAX_MOVES = 12, 6, 20
ITEM_WORDS, SUMMARY_WORDS = 25, 120
OPPONENT = "opponent"


def empty() -> dict[str, Any]:
    return {
        "schema_version": 1,
        "user_claims": [],
        "agent_claims": [],
        "open_questions": [],
        "obligations": [],
        "moves_used": [],
        "summary": "",
    }


def clip(text: str, limit: int, characters: int) -> str:
    return " ".join(text.split()[:limit])[:characters].strip()


def next_id(prefix: str, rows: list[dict[str, Any]]) -> str:
    return f"{prefix}{max((int(row['id'][1:]) for row in rows), default=0) % 999 + 1}"


def fit(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Older settled claims go first, then the oldest."""
    while len(rows) > MAX_CLAIMS:
        rows.remove(next((row for row in rows if row["status"] != "open"), rows[0]))
    return rows


def add_claim(prefix: str, rows: list[dict[str, Any]], text: str, turn: int, **more: str) -> None:
    kept = clip(text, ITEM_WORDS, 240)
    if kept and all(row["text"].casefold() != kept.casefold() for row in rows):
        rows.append({"id": next_id(prefix, rows), **more, "text": kept, "turn": turn, "status": "open"})


def merge(before: Mapping[str, Any], update: Any, *, move: str, turn: int) -> dict[str, Any]:  # noqa: ANN401
    """The next ledger. A broken update costs its bookkeeping and never the reply (GRAPH-04)."""
    after = {
        **before,
        "user_claims": [dict(row) for row in before["user_claims"]],
        "agent_claims": [dict(row) for row in before["agent_claims"]],
        "open_questions": list(before["open_questions"]),
        "moves_used": [*before["moves_used"], move][-MAX_MOVES:],
    }
    if update is None:
        return after
    statuses = {row["id"]: row["status"] for row in update["settled"]}
    for row in [*after["user_claims"], *after["agent_claims"]]:
        status = statuses.get(row["id"])
        # Only the person defends. The opponent's own claims are answered or given up.
        if status and not (row["id"].startswith("o") and status == "defended"):
            row["status"] = status
    for item in update["user_claims"]:
        add_claim("c", after["user_claims"], item["text"], turn)
    if update["agent_claim"]:
        add_claim("o", after["agent_claims"], update["agent_claim"], turn, by=OPPONENT)
    fit(after["user_claims"])
    fit(after["agent_claims"])
    if question := clip(update["question"] or "", ITEM_WORDS, 240):
        row = {"id": next_id("q", after["open_questions"]), "asked_by": OPPONENT, "text": question}
        after["open_questions"] = [*after["open_questions"], {**row, "turn": turn}][-MAX_QUESTIONS:]
    after["summary"] = clip(update["summary"], SUMMARY_WORDS, 900) or before["summary"]
    return (
        after if not contract_issues("duo-ledger", after) else {**before, "moves_used": after["moves_used"]}
    )
