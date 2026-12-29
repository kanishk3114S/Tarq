"""Who speaks next (PRD 16.3), read from the rules and then tried on 10,000 random discussions."""

import random

import pytest

from app.core.contracts import contract_issues
from app.graphs import group_speaker as turns
from app.group import debts

CLAIMS = (
    "Free buses would help cleaners who start early.",
    "I think parking income can pay for all of it.",
    "Who pays for the drivers then?",
    "Smaller towns already tried this and people walked less. What stops us?",
    "Ok.",
)


def window(**changes):
    state = turns.new_state(4)
    for agent in turns.AGENTS:
        state = turns.agent_spoke(state, agent)
    return {**turns.open_window(state), **changes}


def debt(name, owner, due):
    return {"id": name, "owner": owner, "about": "c1", "due_by_message": due}


def owing(*rows, **changes):
    state = window(is_user_window_open=False, **changes)
    return {**state, "ledger": {**state["ledger"], "obligations": list(rows)}}


def test_the_opening_is_agent_a_then_agent_b_then_the_person():
    state = turns.new_state(4)
    assert turns.next_speaker(state) == "agent_a"
    state = turns.agent_spoke(state, "agent_a", mentions=["agent_a"])
    assert turns.next_speaker(state) == "agent_b"
    state = turns.agent_spoke(state, "agent_b", mentions=["agent_a"])
    assert turns.next_speaker(state) == "user"
    state = turns.open_window(state)
    assert state["round"] == 1
    assert contract_issues("group-state", state) == []


def test_the_rules_apply_in_their_order():
    both = [debt("b2", "agent_a", 9), debt("b1", "agent_b", 7)]
    assert turns.next_speaker(owing(*both), hand_raised=True) == "user"
    assert turns.next_speaker({**owing(*both), "is_user_window_open": True}) == "user"
    assert turns.next_speaker(owing(*both, mentioned=["agent_a"])) == "agent_b"
    assert turns.next_speaker(owing(mentioned=["agent_b"])) == "agent_b"
    assert turns.next_speaker(owing(agent_messages_this_round=2)) == "user"
    assert turns.next_speaker(owing(spoken={"agent_a": 5, "agent_b": 3})) == "agent_b"
    # A debt never buys a third message in a row (GROUP-02).
    assert turns.next_speaker(owing(*both, agent_messages_in_a_row=2)) == "user"


def test_the_last_round_closes_with_the_person_first():
    state = turns.open_window(window(is_user_window_open=False, round=4, agent_messages_this_round=2))
    assert (state["stage"], turns.next_speaker(state)) == ("closing", "user")
    state = turns.user_passed(state)
    order = []
    while (speaker := turns.next_speaker(state)) != "over":
        order.append(speaker)
        state = turns.agent_spoke(state, speaker)
    assert sorted(order) == ["agent_a", "agent_b"]


def test_every_second_pass_in_a_row_brings_the_moderator():
    state, invited = window(), []
    for _ in range(4):
        state = turns.user_passed({**state, "is_user_window_open": True})
        invited.append(turns.needs_invitation(state))
    assert invited == [False, True, False, True]
    assert turns.user_spoke(state, state["ledger"])["passes"] == 0


def test_the_person_is_answered_by_whoever_they_named_or_by_the_other_side():
    state = window()
    for side, named, owner in (
        ("for", [], ["agent_b"]),
        ("against", [], ["agent_a"]),
        ("explore", [], ["agent_a"]),
        ("for", ["agent_a"], ["agent_a"]),
        ("for", ["agent_b", "agent_a"], ["agent_b", "agent_a"]),
    ):
        ledger = debts.record(state, CLAIMS[0], side, named)
        assert [row["owner"] for row in ledger["obligations"]] == owner
        assert contract_issues("group-state", {**state, "ledger": ledger}) == []
    ledger = debts.record(state, CLAIMS[3], "for", [])
    assert [row["text"] for row in ledger["user_claims"]] == [
        "Smaller towns already tried this and people walked less.",
        "What stops us?",
    ]
    assert debts.record(state, "Ok.", "for", ["agent_a"])["obligations"] == []


@pytest.mark.parametrize(
    ("claim", "reply", "settles"),
    [
        (
            "Free buses would help cleaners who start early.",
            "Cleaners start early, yes, and buses cost.",
            True,
        ),
        (
            "Free buses would help cleaners who start early.",
            "Taxes are always unpopular in every town.",
            False,
        ),
        ("Kiraya hatane se logon ka paisa bachega.", "Paisa bachega, par kiraya kaun bharega?", True),
        ("किराया हटाने से मज़दूर को मदद मिलेगी।", "मज़दूर को मदद चाहिए, पर किराया कौन भरेगा?", True),
        ("Why?", "Because somebody has to pay.", True),
    ],
)
def test_a_debt_is_settled_by_naming_it_and_by_talking_about_it(claim, reply, settles):
    owed = [{"id": "b1", "text": claim, "turn": 4}]
    assert debts.settled(owed, ["b1"], reply) == (["b1"] if settles else [])
    assert debts.settled(owed, [], reply) == []


def discussion(chance):
    """One random discussion. It checks every rule after every step."""
    state = turns.new_state(chance.choice([3, 4, 6]))
    side = chance.choice(["for", "against", "explore"])
    row, waiting, steps, hand, closed_first = 0, {}, 0, False, False
    while (speaker := turns.next_speaker(state, hand_raised=hand)) != "over":
        steps += 1
        assert steps < 400, "it never ends"
        assert state["round"] <= state["rounds"]
        if speaker == "user":
            state, row, hand = turns.open_window(state), 0, False
            closed_first = closed_first or state["stage"] == "closing"
            if chance.random() < 0.6:
                named = chance.sample(turns.AGENTS, chance.choice([0, 0, 1, 1, 2]))
                before = {item["id"] for item in state["ledger"]["obligations"]}
                ledger = (
                    state["ledger"]
                    if state["stage"] == "closing"
                    else debts.record(state, chance.choice(CLAIMS), side, named)
                )
                state = turns.user_spoke(state, ledger, mentions=named)
                waiting |= {item["id"]: 0 for item in ledger["obligations"] if item["id"] not in before}
            else:
                state = turns.user_passed(state)
                if turns.needs_invitation(state):
                    state = turns.open_window(turns.moderator_spoke(state))
            continue
        assert not hand or state["stage"] == "closing", "a raised hand was passed over"
        row += 1
        assert row <= turns.MAX_IN_A_ROW, "three messages in a row"
        owed = {item["id"]: item["owner"] for item in state["ledger"]["obligations"]}
        mine = [name for name, owner in owed.items() if owner == speaker]
        for name in owed:
            waiting[name] += 1
            assert waiting[name] <= turns.DUE_WITHIN, "a claim waited for a third message"
            assert name in mine or waiting[name] < turns.DUE_WITHIN, "the second message was not its owner's"
        mentions = chance.sample(turns.AGENTS, chance.choice([0, 0, 1, 2]))
        state = turns.agent_spoke(state, speaker, settled=mine, mentions=mentions)
        for name in mine:
            del waiting[name]
        # Raised while the message was being written, or right after it.
        hand = state["stage"] != "closing" and chance.random() < 0.25
    assert closed_first, "it ended without a closing"
    assert not state["ledger"]["obligations"], "somebody was never answered"
    assert contract_issues("group-state", state) == []


def test_ten_thousand_random_discussions_break_no_rule():
    for seed in range(10_000):
        discussion(random.Random(seed))  # noqa: S311
