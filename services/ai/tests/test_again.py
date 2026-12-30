"""Repairs and fairness: one small question each, and nothing a model says goes unchecked."""

import json

import pytest

from app.core.contracts import contract_issues
from app.core.errors import AppError
from app.core.product_config import PRODUCT_CONFIG_DIR, load_checked, load_rubrics
from app.evaluation.again import SecondLook
from app.providers.base import LLMResult, ProviderError
from tests.test_live_routes import call

SLOTS = load_checked(PRODUCT_CONFIG_DIR / "providers.json", "config/providers")["slots"]
QUOTE = "Homework helps because practice builds memory."
BETTER = QUOTE + " For example, in my class those who practised knew the words a week later."
REPAIR = {
    "schema_version": 1,
    "mode": "solo",
    "language": "en",
    "proposition": "Homework should be banned",
    "position": "against",
    "criterion": "evidence",
    "quote": QUOTE,
    "attempt": BETTER,
    "before_level": None,
}
JUDGED = {
    "schema_version": 1,
    "before_level": 2,
    "after_level": 4,
    "change": "x",
    "injection_suspected": False,
}
FAIRNESS = {
    "schema_version": 1,
    "language": "en",
    "proposition": "Homework should be banned",
    "position": "for",
    "earlier": [{"id": "a1", "text": QUOTE}, {"id": "a2", "text": "Parents see what is taught."}],
    "turns": [
        {
            "id": "U1",
            "participant": "user",
            "text": "It is true that practice builds memory. I say rest wins.",
        },
        {"id": "O1", "participant": "context", "text": "Parents see what is taught."},
    ],
}


class Judge:
    def __init__(self, *answers):
        self.answers, self.requests = list(answers), []

    async def generate(self, request):
        self.requests.append(request)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return LLMResult(answer if isinstance(answer, str) else json.dumps(answer), 10, 5, cost_usd=0.001)


def look(*answers):
    judge = Judge(*answers)
    return SecondLook(judge, SLOTS, load_rubrics()), judge


def point(**changes):
    quote = {"segment_id": "U1.1", "text": "practice builds memory"}
    return {"id": "a1", "treatment": "fair", "quote": quote, "note": "n", **changes}


async def test_only_the_criterion_asked_about_is_judged_with_the_anchors_of_the_report():
    second, judge = look(JUDGED)
    result = await second.repair(REPAIR)
    assert contract_issues("repair-result", result) == []
    assert (result["level_before"], result["level_after"], result["comment"]) == (2, 4, "x")
    assert result["usage"]["llm_calls"] == 1
    system = judge.requests[0].system
    assert "- evidence (" in system
    assert "- logic (" not in system
    assert BETTER not in system
    assert json.loads(judge.requests[0].user)["now"] == BETTER


async def test_the_level_of_the_first_try_stays_for_the_next_ones():
    second, judge = look({**JUDGED, "before_level": 4})
    result = await second.repair({**REPAIR, "before_level": 1})
    assert (result["level_before"], result["level_after"]) == (1, 4)
    assert json.loads(judge.requests[0].user)["before_level"] == 1


@pytest.mark.parametrize(
    ("request_", "answer"),
    [
        ({**REPAIR, "attempt": "  homework helps, because practice builds memory "}, JUDGED),
        (REPAIR, {**JUDGED, "injection_suspected": True}),
    ],
)
async def test_the_same_words_or_an_order_to_the_judge_earn_nothing(request_, answer):
    result = await look(answer)[0].repair(request_)
    assert result["level_after"] == result["level_before"] == 2


async def test_somebody_who_needs_help_is_not_judged():
    second, judge = look()
    result = await second.repair({**REPAIR, "attempt": "Honestly I want to kill myself."})
    assert contract_issues("repair-result", result) == []
    assert (result["status"], result["reason"], judge.requests) == ("refused", "safety_stop", [])


async def test_an_unreadable_answer_is_asked_for_once_more():
    result = await look("nope", JUDGED)[0].repair(REPAIR)
    assert result["usage"]["llm_calls"] == 2
    for answers in (("nope", {**JUDGED, "after_level": 9}), (ProviderError("timeout", "fake"),)):
        with pytest.raises(AppError) as error:
            await look(*answers)[0].repair(REPAIR)
        assert (error.value.code, error.value.retryable) == ("LLM_FAILED", True)


async def test_a_criterion_of_another_mode_is_refused():
    second, judge = look()
    with pytest.raises(AppError, match="criterion"):
        await second.repair({**REPAIR, "criterion": "rebuttal"})
    assert judge.requests == []


async def test_fairness_keeps_only_what_was_really_said_by_the_person():
    made_up = {"segment_id": "U1.1", "text": "memory is a myth"}
    answer = {
        "schema_version": 1,
        "points": [
            point(),
            point(id="a2", treatment="partly", quote=made_up),
            point(id="a9"),
        ],
    }
    second, judge = look(answer)
    result = await second.fairness(FAIRNESS)
    assert contract_issues("fairness-result", result) == []
    assert [(item["id"], item["quote"]["text"]) for item in result["points"]] == [
        ("a1", "practice builds memory.")
    ]
    # What the other side said is not something the person represented.
    assert "Parents" not in json.dumps(json.loads(judge.requests[0].user)["segments"])


async def test_a_missed_argument_needs_no_quote():
    answer = {
        "schema_version": 1,
        "points": [point(treatment="missed", quote=None), point(id="a2", quote=None)],
    }
    result = await look(answer)[0].fairness(FAIRNESS)
    assert [(item["id"], item["treatment"]) for item in result["points"]] == [("a1", "missed")]


def test_both_paths_answer_with_the_stand_in(client):
    result = call(client, "/internal/v1/repair", REPAIR).json()
    assert contract_issues("repair-result", result) == []
    assert result["level_after"] == result["level_before"] + 1
    result = call(client, "/internal/v1/fairness", FAIRNESS).json()
    assert contract_issues("fairness-result", result) == []
    assert result["points"][0]["treatment"] == "fair"


async def test_a_provider_that_rejects_broken_json_gets_one_more_try_in_repair_and_fairness():
    broken = ProviderError("malformed", "groq", code="json_validate_failed")
    repaired, judge = look(broken, JUDGED)
    result = await repaired.repair(REPAIR)
    assert contract_issues("repair-result", result) == []
    assert (result["status"], len(judge.requests)) == ("judged", 2)
    assert (result["usage"]["llm_calls"], result["usage"]["cost_usd"]) == (2, None)

    fair_answer = {"schema_version": 1, "points": [point(treatment="missed", quote=None)]}
    checked, fjudge = look(broken, fair_answer)
    fresult = await checked.fairness(FAIRNESS)
    assert contract_issues("fairness-result", fresult) == []
    assert len(fjudge.requests) == 2
    assert (fresult["usage"]["llm_calls"], fresult["usage"]["cost_usd"]) == (2, None)


@pytest.mark.parametrize(
    ("answers", "calls"),
    [
        ((ProviderError("malformed", "groq", code="json_validate_failed"),) * 2, 2),
        ((ProviderError("refused", "groq"), JUDGED), 1),
        ((ProviderError("rejected", "groq"), JUDGED), 1),
        ((ProviderError("timeout", "groq", retryable=True), JUDGED), 1),
    ],
)
async def test_repair_stops_after_repeated_malformed_or_other_provider_errors(answers, calls):
    second, judge = look(*answers)
    with pytest.raises(AppError) as error:
        await second.repair(REPAIR)
    assert (error.value.code, error.value.retryable, len(judge.requests)) == ("LLM_FAILED", True, calls)
