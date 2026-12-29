"""The evaluation graph (PRD 43.1): prepare, eligibility, judge, verify, score, write, check."""

import json
import logging
import time
from collections.abc import Awaitable, Callable, Mapping
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from app.core.contracts import contract_issues, contract_schema
from app.core.logging import log_event
from app.evaluation import findings as select
from app.evaluation.prepare import Prepared, not_eligible, prepare
from app.evaluation.requests import judge_messages, writer_messages
from app.evaluation.result import evaluator_version, not_scored, scored
from app.evaluation.verify import Checked, check_judgement, merge_repair
from app.evaluation.wording import template_wording, wording_problems
from app.providers.base import LLMProvider, LLMRequest, LLMResult, ProviderError
from app.scoring.evaluation import Judged, NotScorable, Scored, score_evaluation
from app.scoring.levels import Placement

MAX_LLM_CALLS = 4


class State(TypedDict, total=False):
    """Everything one evaluation knows. Lives in memory only and is never checkpointed."""

    request: dict[str, Any]
    notify: Callable[[str], None] | None
    told: list[str]
    started: float
    calls: list[LLMResult]
    attempts: int
    prepared: Prepared
    reason: str | None
    judged: dict[str, Any] | None
    checked: Checked | None
    repaired: bool
    scored: Scored
    findings: select.Findings
    wording: dict[str, Any] | None
    wording_problems: list[str]
    rewritten: bool
    from_template: bool
    result: dict[str, Any]


# What the person is told while they wait (PRD 43.1). Each is said once, when that work really starts.
STAGES = {
    "prepare": "reading",
    "verify": "checking_evidence",
    "score": "scoring",
    "write_report": "writing_feedback",
}
Notify = Callable[[str], None]
Step = Callable[[State], Awaitable[dict[str, Any]]]


class Evaluator:
    """Runs one evaluation. Give it providers and configuration once, then call ``run``."""

    def __init__(
        self,
        llm: Mapping[str, LLMProvider],
        slots: Mapping[str, Mapping[str, Any]],
        rubrics: Mapping[str, Any],
        limits: Mapping[str, Any],
    ) -> None:
        self._llm = llm
        self._slots = slots
        self._rubrics = rubrics
        self._limits = limits["scoring"]
        self.version = evaluator_version(rubrics, slots)
        self._graph = self._build()

    async def run(
        self, request: dict[str, Any], notify: Notify | None = None, audit: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """Return a document that matches the evaluation-result contract. Never raises for a bad model.

        ``audit`` is filled with what calibration needs and nobody else sees: how often the judge misquoted.
        """
        if issues := contract_issues("evaluation-request", request):
            raise ValueError(f"evaluation-request: {issues[0]['field'] or '(root)'} {issues[0]['issue']}")
        if self._writer_prompt(request) not in self._rubrics["evaluator"]["writer_prompts"]:
            raise ValueError("evaluation-request: writer_prompt unknown")
        start: State = {
            "request": request,
            "notify": notify,
            "told": [],
            "started": time.perf_counter(),
            "calls": [],
            "attempts": 0,
        }
        final = await self._graph.ainvoke(start, {"recursion_limit": 20})
        result: dict[str, Any] = final["result"]
        if issues := contract_issues("evaluation-result", result):
            raise RuntimeError(f"evaluation-result: {issues[0]['field'] or '(root)'} {issues[0]['issue']}")
        found = final.get("checked")
        rejected = 0 if found is None else found.quotes_rejected
        if audit is not None:
            audit["quotes_rejected_count"] = rejected
        log_event(
            "evaluation.finished",
            quotes_rejected_count=rejected,
            outcome=result["status"],
            reason=result["reason"],
            evaluator_version=result["evaluator_version"],
            llm_calls=result["usage"]["llm_calls"],
            latency_ms=result["usage"]["latency_ms"],
            cost_usd=result["usage"]["cost_usd"],
        )
        return result

    def _writer_prompt(self, request: Mapping[str, Any]) -> int:
        """The one an admin activated, or the one from the configuration (PRD 26)."""
        return int(request.get("writer_prompt") or self._rubrics["evaluator"]["writer_prompt"])

    def _build(self) -> Any:  # noqa: ANN401
        graph = StateGraph(State)
        steps: dict[str, Step] = {
            "prepare": self._prepare,
            "judge": self._judge,
            "verify": self._verify,
            "score": self._score,
            "write_report": self._write,
            "check_report": self._check_wording,
            "finish": self._finish,
        }
        for name, step in steps.items():
            graph.add_node(name, self._announced(name, step))  # type: ignore[call-overload]
        graph.add_edge(START, "prepare")
        graph.add_conditional_edges(
            "prepare", lambda s: "finish" if s.get("reason") else "judge", ["finish", "judge"]
        )
        graph.add_conditional_edges(
            "judge", lambda s: "finish" if s.get("reason") else "verify", ["finish", "verify"]
        )
        graph.add_conditional_edges("verify", self._after_verify, ["judge", "score", "finish"])
        graph.add_conditional_edges(
            "score", lambda s: "finish" if s.get("reason") else "write_report", ["finish", "write_report"]
        )
        graph.add_edge("write_report", "check_report")
        graph.add_conditional_edges(
            "check_report",
            lambda s: "write_report" if s["wording"] is None else "finish",
            ["write_report", "finish"],
        )
        graph.add_edge("finish", END)
        return graph.compile()

    @staticmethod
    def _announced(name: str, step: Step) -> Step:
        stage = STAGES.get(name)

        async def run(state: State) -> dict[str, Any]:
            notify = state.get("notify")
            if stage is not None and notify is not None and stage not in state["told"]:
                state["told"].append(stage)
                notify(stage)
            return await step(state)

        return run

    async def _ask(
        self, slot: str, contract: str, messages: tuple[str, str], state: State
    ) -> tuple[Any, dict[str, Any]]:
        """One model call. Returns the parsed answer, or None when it does not match its contract."""
        attempts = state["attempts"] + 1
        if attempts > MAX_LLM_CALLS:
            raise RuntimeError("the graph asked for a fifth model call (EVAL-01)")
        options = self._slots[slot]
        answer = await self._llm[slot].generate(
            LLMRequest(
                slot=slot,
                system=messages[0],
                user=messages[1],
                max_output_tokens=options["max_output_tokens"],
                temperature=options["temperature"],
                json_schema=contract_schema(contract),
            )
        )
        changes = {"calls": [*state["calls"], answer], "attempts": attempts}
        try:
            value = json.loads(answer.text)
        except ValueError:
            value = None
        issues = contract_issues(contract, value)
        if issues:
            log_event(
                "model.malformed", level=logging.WARNING, slot=slot, issues=issues[:5], outcome="malformed"
            )
        return (None if issues else value), changes

    @staticmethod
    def _judge_contract(state: State) -> str:
        return "judge-output-duo" if state["request"]["mode"] == "duo" else "judge-output"

    def _criteria(self, state: State) -> list[dict[str, Any]]:
        criteria: list[dict[str, Any]] = self._rubrics["modes"][state["request"]["mode"]]
        return criteria

    async def _prepare(self, state: State) -> dict[str, Any]:
        prepared = prepare(state["request"]["turns"])
        reason = not_eligible(state["request"], prepared, min_words=self._limits["min_words"])
        return {"prepared": prepared, "reason": reason}

    async def _judge(self, state: State) -> dict[str, Any]:
        checked = state.get("checked")
        problems = None
        if state.get("repaired") is False:
            problems = checked.problems if checked else {"all": "the answer did not match the schema"}
        messages = judge_messages(state["request"], state["prepared"], self._criteria(state), problems)
        repaired = None if problems is None else True
        try:
            value, changes = await self._ask("judge", self._judge_contract(state), messages, state)
        except ProviderError as error:
            log_event("model.failed", level=logging.WARNING, slot="judge", kind=error.kind, outcome="error")
            if checked is not None:
                # What was already proven still counts. Scoring decides whether it is enough.
                return {"judged": None, "repaired": True, "attempts": state["attempts"] + 1}
            if error.kind == "malformed" and not repaired:
                # A provider that rejects broken JSON itself (e.g. Groq 400 json_validate_failed)
                # should get the same single repair attempt as one that returns broken JSON.
                return {"judged": None, "repaired": None, "attempts": state["attempts"] + 1}
            return {"reason": "provider_failed", "attempts": state["attempts"] + 1}
        return {**changes, "judged": value, "repaired": repaired}

    async def _verify(self, state: State) -> dict[str, Any]:
        earlier, value = state.get("checked"), state["judged"]
        fresh = None
        if value is not None:
            fresh = check_judgement(value, state["prepared"], [item["key"] for item in self._criteria(state)])
        checked = merge_repair(earlier, fresh) if earlier and fresh else fresh or earlier
        if state["repaired"]:
            return {"checked": checked, "reason": None if checked else "judge_failed"}
        return {"checked": checked, "repaired": False if checked is None or checked.problems else None}

    @staticmethod
    def _after_verify(state: State) -> str:
        if state.get("reason"):
            return "finish"
        return "judge" if state["repaired"] is False else "score"

    async def _score(self, state: State) -> dict[str, Any]:
        checked, prepared = state["checked"], state["prepared"]
        if checked is None:
            raise RuntimeError("scoring needs a checked judgement")
        rows = []
        for item in self._criteria(state):
            found = checked.criteria.get(item["key"])
            level = None if found is None else found["level"]
            placement: Placement = "mid" if found is None else found["placement"]
            rows.append(Judged(item["key"], item["weight"], item["skill"], level, placement))
        try:
            result = score_evaluation(
                rows,
                position_flipped=checked.position_flipped and state["request"]["position"] != "explore",
                low_confidence=prepared.user_words < self._limits["low_confidence_below_words"],
                edited=prepared.edited_ratio > self._limits["edited_ratio_max"],
            )
        except NotScorable:
            return {"reason": "judge_failed"}
        return {"scored": result, "findings": select.find(checked, result.criteria, prepared)}

    async def _write(self, state: State) -> dict[str, Any]:
        checked = state["checked"]
        if checked is None:
            raise RuntimeError("the report needs a checked judgement")
        problems = state.get("wording_problems", [])
        keys = list(checked.criteria)
        prompt = self._writer_prompt(state["request"])
        messages = writer_messages(
            state["request"], checked, state["findings"], keys, problems, prompt=prompt
        )
        rewritten = bool(problems)
        try:
            value, changes = await self._ask("report_writer", "report-writer-output", messages, state)
        except ProviderError as error:
            log_event(
                "model.failed", level=logging.WARNING, slot="report_writer", kind=error.kind, outcome="error"
            )
            again = error.kind == "malformed" and not rewritten and state["attempts"] + 1 < MAX_LLM_CALLS
            return {"wording": None, "rewritten": not again, "attempts": state["attempts"] + 1}
        return {**changes, "wording": value, "rewritten": rewritten}

    async def _check_wording(self, state: State) -> dict[str, Any]:
        checked, wording, request = state["checked"], state["wording"], state["request"]
        if checked is None:
            raise RuntimeError("the report needs a checked judgement")
        keys = list(checked.criteria)
        said = " ".join([request["proposition"], *(item.text for item in state["prepared"].segments)])
        problems = ["the answer did not match the schema"]
        if wording is not None:
            problems = wording_problems(
                wording, state["findings"], keys, language=request["language"], said=said
            )
        if not problems:
            return {"from_template": False}
        log_event("report.rejected", level=logging.WARNING, issues=problems, outcome="rejected")
        if state["rewritten"]:
            return {
                "wording": template_wording(state["findings"], keys, request["language"]),
                "from_template": True,
            }
        return {"wording": None, "wording_problems": problems}

    async def _finish(self, state: State) -> dict[str, Any]:
        common = {
            "version": evaluator_version(self._rubrics, self._slots, self._writer_prompt(state["request"])),
            "request": state["request"],
            "prepared": state["prepared"],
            "calls": state["calls"],
            "attempts": state["attempts"],
            "latency_ms": round((time.perf_counter() - state["started"]) * 1000),
        }
        if reason := state.get("reason"):
            return {"result": not_scored(reason=reason, **common)}
        checked, wording = state["checked"], state["wording"]
        if checked is None or wording is None:
            raise RuntimeError("a scored evaluation needs a judgement and wording")
        return {
            "result": scored(
                criteria=self._criteria(state),
                checked=checked,
                score=state["scored"],
                findings=state["findings"],
                wording=wording,
                from_template=state["from_template"],
                **common,
            )
        }
