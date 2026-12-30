"""One message of one agent: asked for, checked by code, asked for once more, and never sent unchecked."""

import asyncio
import json
import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.core.contracts import contract_issues, contract_schema
from app.core.logging import log_event
from app.duo.guards import MIN_REPLY_WORDS, Guard
from app.graphs.group_speaker import SIDES
from app.group import debts
from app.group.guards import MAX_OVERLAP, is_safe, keeps_side, overlap
from app.group.prompt import agent_messages, safe_line
from app.providers.base import LLMProvider, LLMRequest, LLMResult, ProviderError

SLOT = "group_agent"
CONTRACT = "group-agent-output"
MAX_TRIES = 2
TASKS = {"opening": "open", "closing": "close"}


@dataclass(slots=True)
class Draft:
    """One agent's message while it is written and checked. ``problems`` say why it may not be sent."""

    agent: str
    owed: list[dict[str, Any]]
    text: str = ""
    kept: list[str] = field(default_factory=list)
    settled: list[str] = field(default_factory=list)
    mentions: list[str] = field(default_factory=list)
    summary: str = ""
    problems: list[str] = field(default_factory=list)
    is_skipped: bool = False
    calls: list[LLMResult] = field(default_factory=list)
    tries: int = 0

    @property
    def goes_again(self) -> bool:
        return bool(self.problems) and self.tries < MAX_TRIES


class Writer:
    def __init__(
        self,
        llm: LLMProvider,
        options: Mapping[str, Any],
        limits: Mapping[str, Any],
        agents: Mapping[str, Any],
    ) -> None:
        self._llm = llm
        self._options = options
        self._limits = limits
        self._agents = agents

    def _words(self, state: Mapping[str, Any]) -> tuple[int, int]:
        if state["stage"] == "closing":
            return MIN_REPLY_WORDS, self._limits["closing_words"]
        return self._limits["reply_words_min"], self._limits["reply_words_max"]

    async def write(
        self,
        draft: Draft,
        request: Mapping[str, Any],
        state: Mapping[str, Any],
        recent: Sequence[Mapping[str, Any]],
    ) -> None:
        """Ask once and check the answer. What was wrong with the last try goes along."""
        system, user = agent_messages(
            request,
            draft.agent,
            TASKS.get(state["stage"], "discuss"),
            agents=self._agents,
            words=self._words(state),
            owed=draft.owed,
            recent=recent,
            summary=state["ledger"]["summary"],
            repair=draft.problems,
        )
        draft.tries += 1
        asked = LLMRequest(
            slot=SLOT,
            system=system,
            user=user,
            max_output_tokens=self._options["max_output_tokens"],
            temperature=self._options["temperature"],
            json_schema=contract_schema(CONTRACT),
        )
        try:
            async with asyncio.timeout(self._options["timeout_ms"] / 1000):
                answer = await self._llm.generate(asked)
        except TimeoutError:
            raise ProviderError("timeout", self._options["provider"], retryable=True) from None
        except ProviderError as error:
            if error.kind != "malformed":
                raise
            log_event("model.malformed", level=logging.WARNING, slot=SLOT, outcome="malformed")
            draft.problems = ["too_short"]
            return
        draft.calls.append(answer)
        said = [request["proposition"], request["title"], *(item["text"] for item in recent)]
        guard = Guard(self._words(state)[1], list(request["evidence_pack"]), tuple(said))
        own = [item["text"] for item in recent if item["speaker"] == draft.agent]
        draft.problems = self._check(draft, answer.text, guard, own)

    @staticmethod
    def _check(draft: Draft, answer: str, guard: Guard, own: Sequence[str]) -> list[str]:
        """Fill in the draft and name what is wrong with it."""
        try:
            output = json.loads(answer)
        except ValueError:
            output = None
        if contract_issues(CONTRACT, output):
            log_event("model.malformed", level=logging.WARNING, slot=SLOT, outcome="malformed")
            return ["too_short"]
        for sentence in output["reply"]:
            guard.take(sentence)
        if guard.dropped:
            log_event("reply.trimmed", issues=guard.dropped, outcome="trimmed")
        draft.kept, draft.text = guard.kept, " ".join(guard.kept)
        draft.settled = debts.settled(draft.owed, output["obligation_ids"], draft.text)
        draft.mentions = [name for name in output["mentions"] if name != draft.agent]
        draft.summary = output["summary"]
        wrong = {
            "too_short": guard.words < MIN_REPLY_WORDS or not is_safe(draft.text),
            "position": not keeps_side(SIDES[draft.agent], output["stance"], draft.text),
            "repeats": overlap(draft.text, own) > MAX_OVERLAP,
            "debts": len(draft.settled) < len(draft.owed),
        }
        return [name for name, is_wrong in wrong.items() if is_wrong]

    def settle(self, draft: Draft, request: Mapping[str, Any], state: Mapping[str, Any]) -> None:
        """After the second failure: skip an agent who only repeats itself, or say something reviewed."""
        if not draft.problems:
            return
        log_event(
            "reply.rejected",
            level=logging.WARNING,
            issues=draft.problems,
            attempts=draft.tries,
            outcome="rejected",
        )
        if draft.goes_again:
            return
        is_closing = state["stage"] == "closing"
        if draft.problems == ["repeats"] and not draft.owed and not is_closing:
            draft.is_skipped = True
            return
        # The newest of what is owed is quoted. What is older is settled with it: it had its two messages.
        claim = draft.owed[-1]["text"] if draft.owed else None
        draft.text = safe_line(draft.agent, request["language"], claim, is_closing=is_closing)
        draft.kept, draft.mentions = [draft.text], []
        draft.settled = [debt["id"] for debt in draft.owed]
