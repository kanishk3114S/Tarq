"""Who speaks next in a discussion (PRD 16.3). Plain code on plain data: no model, no clock, no chance."""

from collections.abc import Iterable, Mapping
from typing import Any, Literal

from app.duo.ledger import empty

AGENTS = ("agent_a", "agent_b")
SIDES = {"agent_a": "for", "agent_b": "against"}
# Two messages of agents, then the person gets a window. The opening pair counts too (GROUP-02).
MAX_IN_A_ROW = 2
PER_ROUND = 2
# How soon a claim or a question of the person has to be answered (GROUP-01).
DUE_WITHIN = 2

Speaker = Literal["user", "agent_a", "agent_b", "over"]
State = dict[str, Any]


def other(agent: str) -> str:
    return "agent_b" if agent == "agent_a" else "agent_a"


def new_state(rounds: int) -> State:
    return {
        "schema_version": 1,
        "stage": "opening",
        "round": 0,
        "rounds": rounds,
        "message_number": 0,
        "agent_messages_this_round": 0,
        "agent_messages_in_a_row": 0,
        "is_user_window_open": False,
        "passes": 0,
        "spoken": {"agent_a": 0, "agent_b": 0},
        "mentioned": [],
        "ledger": empty(),
    }


def quietest(state: Mapping[str, Any]) -> Speaker:
    """The agent who spoke least recently. Before anybody spoke it is agent A."""
    return "agent_b" if state["spoken"]["agent_b"] < state["spoken"]["agent_a"] else "agent_a"


def _oldest_debt(state: Mapping[str, Any]) -> str | None:
    debts = state["ledger"]["obligations"]
    return (
        min(debts, key=lambda debt: (debt["due_by_message"], int(debt["id"][1:])))["owner"] if debts else None
    )


def next_speaker(state: Mapping[str, Any], *, hand_raised: bool = False) -> Speaker:
    """PRD 16.3, in its order. "Start the next round" is the person's turn: see ``open_window``."""
    if state["stage"] == "over":
        return "over"
    if state["stage"] == "closing":
        if state["is_user_window_open"]:
            return "user"
        return "over" if state["agent_messages_this_round"] >= len(AGENTS) else quietest(state)
    if hand_raised or state["is_user_window_open"] or state["agent_messages_in_a_row"] >= MAX_IN_A_ROW:
        return "user"
    if owner := _oldest_debt(state):
        return owner  # type: ignore[return-value]
    if state["mentioned"]:
        return state["mentioned"][0]  # type: ignore[no-any-return]
    # A hand raised between the two openings must not cost agent B its opening.
    is_opening = state["stage"] == "opening" and not all(state["spoken"].values())
    if state["agent_messages_this_round"] >= PER_ROUND and not is_opening:
        return "user"
    return quietest(state)


def open_window(state: Mapping[str, Any]) -> State:
    """Give the person the floor. A round is over when the agents have spoken. The last one closes it."""
    after = {**state, "is_user_window_open": True, "agent_messages_in_a_row": 0, "mentioned": []}
    if state["is_user_window_open"] or state["agent_messages_this_round"] < PER_ROUND:
        return after
    after["agent_messages_this_round"] = 0
    if state["round"] >= state["rounds"]:
        return {**after, "stage": "closing"}
    return {**after, "stage": "rounds", "round": state["round"] + 1}


def agent_spoke(
    state: Mapping[str, Any], agent: str, *, settled: Iterable[str] = (), mentions: Iterable[str] = ()
) -> State:
    """An agent's message, or its turn that was skipped: both use up the turn, so nobody waits for ever."""
    number, done = state["message_number"] + 1, set(settled)
    debts = [debt for debt in state["ledger"]["obligations"] if debt["id"] not in done]
    return {
        **state,
        "message_number": number,
        "agent_messages_this_round": state["agent_messages_this_round"] + 1,
        "agent_messages_in_a_row": state["agent_messages_in_a_row"] + 1,
        "spoken": {**state["spoken"], agent: number},
        "mentioned": [name for name in mentions if name != agent][:1],
        "ledger": {**state["ledger"], "obligations": debts},
    }


def user_spoke(state: Mapping[str, Any], ledger: Mapping[str, Any], *, mentions: Iterable[str] = ()) -> State:
    """The person's message. ``ledger`` already holds what the agents now owe them."""
    return {
        **_window_closed(state),
        "message_number": state["message_number"] + 1,
        "passes": 0,
        "mentioned": list(mentions),
        "ledger": dict(ledger),
    }


def user_passed(state: Mapping[str, Any]) -> State:
    return {**_window_closed(state), "passes": state["passes"] + 1}


def needs_invitation(state: Mapping[str, Any]) -> bool:
    """GROUP-07: after two passes in a row the moderator asks a question and the agents wait."""
    return bool(state["stage"] == "rounds" and state["passes"] > 0 and state["passes"] % 2 == 0)


def moderator_spoke(state: Mapping[str, Any]) -> State:
    return {**state, "message_number": state["message_number"] + 1}


def finish(state: Mapping[str, Any]) -> State:
    return {**_window_closed(state), "stage": "over"}


def _window_closed(state: Mapping[str, Any]) -> State:
    return {**state, "is_user_window_open": False, "agent_messages_in_a_row": 0, "mentioned": []}
