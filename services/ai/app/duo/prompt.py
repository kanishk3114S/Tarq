"""Builds what the opponent sees, inside a fixed budget (PRD 44.2, 45)."""

import json
from collections.abc import Mapping
from typing import Any

from app.core.text import estimate_tokens
from app.duo.guards import is_unclear
from app.evaluation.wording import TEMPLATE
from app.prompts import data, render

BLOCKS = "opponent/blocks.v1.json"
INPUT_TOKENS = 4000
SAME_MOVE_LIMIT = 2
OTHER = {"for": "against", "against": "for"}


def blocked_move(moves: list[str]) -> str | None:
    """DUO-03: never the same move three times in a row."""
    last = moves[-SAME_MOVE_LIMIT:]
    return last[0] if len(last) == SAME_MOVE_LIMIT and len(set(last)) == 1 else None


def _trim(system: str, body: dict[str, Any]) -> str:
    """CTX-01: old turns go first, then settled claims, then facts. Rules and the newest turn always stay."""
    text = json.dumps(body, ensure_ascii=False)
    while estimate_tokens(system) + estimate_tokens(text) > INPUT_TOKENS:
        state = body.get("state") or {}
        claims = [
            (key, row)
            for key in ("user_claims", "agent_claims")
            for row in state.get(key, [])
            if row["status"] != "open"
        ]
        if body.get("recent_turns"):
            body["recent_turns"] = body["recent_turns"][1:]
        elif claims:
            key, row = claims[0]
            state[key] = [item for item in state[key] if item is not row]
        elif body["facts"]:
            body["facts"] = body["facts"][:-1]
        else:
            break
        text = json.dumps(body, ensure_ascii=False)
    return text


def opponent_messages(request: Mapping[str, Any], max_words: int) -> tuple[str, str]:
    """System and user message. A request without ``user_text`` is the opening."""
    blocks = data(BLOCKS)
    is_opening = "user_text" not in request
    values = {
        "ai_side": OTHER[request["user_side"]],
        "user_side": request["user_side"],
        "personality": blocks["personality"][request["personality"]],
        "difficulty": blocks["difficulty"][request["difficulty"]],
        "max_words": str(max_words),
        "language_name": data(TEMPLATE)["language_names"][request["language"]],
        "careful": blocks["careful"] if request["careful"] else "",
    }
    body: dict[str, Any] = {
        "proposition": request["proposition"],
        "your_side": OTHER[request["user_side"]],
        "facts": [dict(item) for item in request["evidence_pack"]],
    }
    if is_opening:
        system = render("opponent/open.v1.md", **values)
        return system, _trim(system, body)
    ledger = request["ledger"]
    blocked = blocked_move(ledger["moves_used"])
    system = render(
        "opponent/turn.v1.md",
        blocked=f" Not {blocked}, you just did that twice." if blocked else "",
        **values,
    )
    body.update(
        round=request["round"],
        rounds=request["rounds"],
        state={key: ledger[key] for key in ("user_claims", "agent_claims", "open_questions", "summary")},
        recent_turns=[
            {"speaker": "PERSON" if turn["participant"] == "user" else "YOU", "text": turn["text"]}
            for turn in request["recent_turns"]
        ],
        newest_turn=request["user_text"],
        note="The newest turn is too short to answer. Use clarify_prompt."
        if is_unclear(request["user_text"])
        else None,
    )
    return system, _trim(system, body)
