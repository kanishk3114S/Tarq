"""What the agents owe the person (GROUP-01): made by code from their words, settled only by an answer."""

from collections.abc import Mapping, Sequence
from typing import Any

from app.core.text import normalise, words
from app.duo.guards import sentences
from app.duo.ledger import (
    ITEM_WORDS,
    MAX_CLAIMS,
    MAX_QUESTIONS,
    SUMMARY_WORDS,
    add_claim,
    clip,
    fit,
    next_id,
)
from app.graphs.group_speaker import DUE_WITHIN, SIDES, quietest
from app.prompts import data

MAX_DEBTS = 6
MIN_CLAIM_WORDS = 4
STEM = 5


def _is_question(sentence: str) -> bool:
    return sentence.rstrip("\"'\u201d\u2019) ").endswith("?")


def points(text: str) -> list[str]:
    """What asks for an answer: the fullest claim and the first question, in the order they were said."""
    said = [clip(sentence, ITEM_WORDS, 240) for sentence in sentences(text)]
    claims = [item for item in said if not _is_question(item) and len(words(item)) >= MIN_CLAIM_WORDS]
    questions = [item for item in said if _is_question(item) and len(words(item)) >= 2]
    chosen = [*([max(claims, key=lambda item: len(words(item)))] if claims else []), *questions[:1]]
    return [item for item in said if item in chosen]


def owners(state: Mapping[str, Any], user_side: str, addressed: Sequence[str]) -> list[str]:
    """Whoever was named answers. Otherwise the agent on the other side: the person should meet resistance."""
    if addressed:
        return list(dict.fromkeys(addressed))
    if user_side == "explore":
        return [quietest(state)]
    return [next(agent for agent, side in SIDES.items() if side != user_side)]


def record(state: Mapping[str, Any], text: str, user_side: str, addressed: Sequence[str]) -> dict[str, Any]:
    """The ledger after the person spoke: their points, and a debt for whoever has to answer each one."""
    before, number = state["ledger"], state["message_number"] + 1
    claims = [dict(row) for row in before["user_claims"]]
    debts = [dict(row) for row in before["obligations"]]
    said, who = points(text), owners(state, user_side, addressed)
    for position in range(max(len(said), len(who)) if said else 0):
        point = said[min(position, len(said) - 1)]
        known = next((row for row in claims if row["text"] == point and row["turn"] == number), None)
        if known is None:
            known = {"id": next_id("c", claims), "text": point, "turn": number, "status": "open"}
            claims.append(known)
        debts.append(
            {
                "id": next_id("b", debts),
                "owner": who[position % len(who)],
                "about": known["id"],
                "due_by_message": number + DUE_WITHIN,
            }
        )
    debts = debts[-MAX_DEBTS:]
    owed = {debt["about"] for debt in debts}
    while len(claims) > MAX_CLAIMS:
        claims.remove(next((row for row in claims if row["id"] not in owed), claims[0]))
    return {**before, "user_claims": claims, "obligations": debts}


def _stems(text: str) -> set[str]:
    common = data("group/common_words.v1.json")["words"]
    return {word[:STEM] for word in normalise(text).split() if len(word) > 3 and word not in common}


def answers(reply: str, claim: str) -> bool:
    """Does the reply talk about what was said? Shared words decide, never what the model says."""
    about = _stems(claim)
    if not about:
        # Nothing to compare, such as "Why?". Any answer has to do.
        return True
    return len(about & _stems(reply)) >= (1 if len(about) < 5 else 2)


def owed_by(ledger: Mapping[str, Any], agent: str) -> list[dict[str, Any]]:
    """The debts of one agent with the words they are about."""
    claims = {row["id"]: row for row in ledger["user_claims"]}
    mine = [debt for debt in ledger["obligations"] if debt["owner"] == agent and debt["about"] in claims]
    return [
        {"id": debt["id"], **{key: claims[debt["about"]][key] for key in ("text", "turn")}} for debt in mine
    ]


def settled(owed: Sequence[Mapping[str, Any]], cited: Sequence[str], reply: str) -> list[str]:
    """A debt is settled when the message names it and is about it. One of the two is not enough."""
    return [debt["id"] for debt in owed if debt["id"] in cited and answers(reply, debt["text"])]


def remember(ledger: Mapping[str, Any], message: Mapping[str, Any], number: int) -> dict[str, Any]:
    """The ledger after an agent spoke. Its claim and its question are taken from what it really said."""
    after = {**ledger, "agent_claims": [dict(row) for row in ledger["agent_claims"]]}
    about = {row["about"] for row in ledger["obligations"] if row["id"] in message["settled"]}
    still = {row["about"] for row in ledger["obligations"] if row["id"] not in message["settled"]}
    after["user_claims"] = [
        {**row, "status": "answered"} if row["id"] in about - still else row for row in ledger["user_claims"]
    ]
    said = sentences(message["text"])
    claims = [item for item in said if not _is_question(item)]
    if claims:
        add_claim("o", after["agent_claims"], max(claims, key=len), number, by=message["speaker"])
        fit(after["agent_claims"])
    if questions := [clip(item, ITEM_WORDS, 240) for item in said if _is_question(item)]:
        row = {"id": next_id("q", after["open_questions"]), "asked_by": message["speaker"]}
        row |= {"text": questions[-1], "turn": number}
        after["open_questions"] = [*after["open_questions"], row][-MAX_QUESTIONS:]
    after["summary"] = clip(message["summary"], SUMMARY_WORDS, 900) or ledger["summary"]
    return after


def replied(ledger: Mapping[str, Any], addressed: Sequence[str]) -> dict[str, Any]:
    """The person spoke, so the questions of whoever they answered are no longer open."""
    open_ones = [row for row in ledger["open_questions"] if addressed and row["asked_by"] not in addressed]
    return {**ledger, "open_questions": open_ones}
