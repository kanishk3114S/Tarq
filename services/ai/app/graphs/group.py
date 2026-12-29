"""A discussion with two agents (PRD 16, 43.3): one request runs until the person is next."""

import asyncio
import logging
from collections.abc import AsyncIterator, Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime

from app.core.logging import log_event
from app.duo.memory import Memory, MemoryLost, thread_id
from app.duo.speech import Speaker
from app.evaluation.safety import needs_help
from app.graphs import group_speaker as turns
from app.group import debts, moderator
from app.group.writer import SLOT, Draft, Writer
from app.prompts import data
from app.providers.base import LLMProvider, ProviderError, TTSProvider
from app.providers.usage import llm_usage

HELP = "opponent/blocks.v1.json"


class State(TypedDict, total=False):
    """What is worth keeping when a delivery is lost: what the agents said. Never what the person said."""

    step_id: str
    number: int
    messages: list[dict[str, Any]]


@dataclass(slots=True)
class Run:
    """One request while it runs. ``state`` is the discussion after every message so far. Never saved."""

    request: Mapping[str, Any]
    emit: Callable[[dict[str, Any]], None]
    state: dict[str, Any]
    recent: list[dict[str, Any]]
    speaker: str = ""
    draft: Draft | None = None
    messages: list[dict[str, Any]] = field(default_factory=list)


class Discussion:
    """Give it providers and configuration once, then call ``lines`` for each step."""

    def __init__(
        self,
        llm: LLMProvider,
        tts: TTSProvider,
        config: Mapping[str, Any],
        limits: Mapping[str, Any],
        agents: Mapping[str, Any],
        memory: Memory,
    ) -> None:
        self._writer = Writer(llm, config["slots"][SLOT], limits["group"], agents)
        self._tts = tts
        self._options = config["slots"][SLOT]
        self._voice = config["tts"]
        self._agents = agents
        self._memory = memory
        self._graph = self._build()

    def _build(self) -> StateGraph[State, Run, State, State]:
        graph = StateGraph(State, context_schema=Run)
        for step in (
            self._apply_event,
            self._select_speaker,
            self._compose,
            self._guard_output,
            self._commit,
            self._hand_over,
        ):
            graph.add_node(step.__name__.removeprefix("_"), step)  # type: ignore[call-overload]
        graph.add_edge(START, "apply_event")
        graph.add_edge("apply_event", "select_speaker")
        graph.add_conditional_edges(
            "select_speaker",
            lambda _state, runtime: "compose" if runtime.context.speaker in turns.AGENTS else "hand_over",
            ["compose", "hand_over"],
        )
        graph.add_edge("compose", "guard_output")
        graph.add_conditional_edges(
            "guard_output",
            lambda _state, runtime: "compose" if self._draft(runtime.context).goes_again else "commit",
            ["compose", "commit"],
        )
        graph.add_edge("commit", "select_speaker")
        graph.add_edge("hand_over", END)
        return graph

    # What happened

    async def _apply_event(self, _state: State, runtime: Runtime[Run]) -> State:
        run = runtime.context
        event, kind = run.request["event"], run.request["event"]["type"]
        start = run.state["message_number"]
        if kind == "open" and start == 0:
            text = moderator.opening(run.request["proposition"], self._agents, run.request["language"])
            self._moderate(run, text)
        elif kind == "pass":
            run.state = turns.user_passed(run.state)
            if turns.needs_invitation(run.state):
                language = run.request["language"]
                question = moderator.invitation(run.state["ledger"], self._agents, language)
                # The window opens first, so a delivery that stops here still ends with the person next.
                run.state = turns.open_window(run.state)
                self._moderate(run, question)
        elif kind == "user_turn":
            self._listen(run, event)
        return {"step_id": run.request["step_id"], "number": start, "messages": []}

    def _listen(self, run: Run, event: Mapping[str, Any]) -> None:
        if needs_help(event["text"]):
            # PRD 46.4: fixed, reviewed words, no model, and the discussion ends.
            log_event("group.safety_stop", level=logging.WARNING, outcome="stopped")
            run.state = turns.finish(run.state)
            words = data(HELP)["needs_help"][run.request["language"]]
            self._moderate(run, words, safety="needs_help")
            return
        reply_to = event["reply_to"]
        addressed = [*([reply_to["speaker"]] if reply_to else []), *event["mentions"]]
        ledger = run.state["ledger"]
        if run.state["stage"] != "closing":
            ledger = debts.record(run.state, event["text"], run.request["user_side"], addressed)
            ledger = debts.replied(ledger, addressed)
        run.state = turns.user_spoke(run.state, ledger, mentions=event["mentions"])
        said = {"turn_id": event["turn_id"], "number": run.state["message_number"], "speaker": "user"}
        if all(item["turn_id"] != event["turn_id"] for item in run.recent):
            run.recent.append({**said, "text": event["text"]})
        else:
            run.recent = [
                {**item, **said} if item["turn_id"] == event["turn_id"] else item for item in run.recent
            ]

    def _moderate(self, run: Run, text: str, *, safety: str | None = None) -> None:
        run.state = turns.moderator_spoke(run.state)
        self._say(run, {"speaker": "moderator", "text": text, "settled": [], "mentions": []}, safety=safety)

    # Who is next

    async def _select_speaker(self, _state: State, runtime: Runtime[Run]) -> State:
        run = runtime.context
        # GROUP-02: Node saw the hand between two messages. The person is next, and no agent is asked.
        is_raised = run.request["event"]["type"] == "hand"
        run.speaker = turns.next_speaker(run.state, hand_raised=is_raised)
        run.draft = None
        if run.speaker in turns.AGENTS:
            run.draft = Draft(run.speaker, debts.owed_by(run.state["ledger"], run.speaker))
            run.emit({"type": "stage", "stage": "generating_response", "speaker": run.speaker})
        return {}

    async def _hand_over(self, _state: State, runtime: Runtime[Run]) -> State:
        """The person's window, the closing stage, or the end."""
        run = runtime.context
        if run.speaker == "user":
            before = run.state["stage"]
            run.state = turns.open_window(run.state)
            if run.state["stage"] == "closing" != before:
                self._moderate(run, moderator.closing(self._agents, run.request["language"]))
        else:
            run.state = turns.finish(run.state)
        return {"messages": run.messages}

    # One message of an agent

    @staticmethod
    def _draft(run: Run) -> Draft:
        if run.draft is None:
            raise RuntimeError("no agent is speaking")
        return run.draft

    async def _compose(self, _state: State, runtime: Runtime[Run]) -> State:
        run = runtime.context
        await self._writer.write(self._draft(run), run.request, run.state, run.recent)
        return {}

    async def _guard_output(self, _state: State, runtime: Runtime[Run]) -> State:
        run = runtime.context
        self._writer.settle(self._draft(run), run.request, run.state)
        return {}

    async def _commit(self, _state: State, runtime: Runtime[Run]) -> State:
        run = runtime.context
        draft = self._draft(run)
        # Before the message, so the budget of the whole discussion counts it (CTX-02).
        usage = llm_usage(draft.calls, draft.tries, self._options)
        run.emit({"type": "usage", "speaker": draft.agent, "items": usage})
        message = {
            "speaker": draft.agent,
            "text": "" if draft.is_skipped else draft.text,
            "settled": draft.settled,
            "mentions": draft.mentions[:1],
            "summary": draft.summary,
        }
        self._take(run, message)
        if not draft.is_skipped:
            await self._speak(run, draft)
        return {}

    def _take(self, run: Run, message: dict[str, Any]) -> None:
        """Apply one message of an agent and send it. A replay after a lost delivery goes the same way."""
        owed = {debt["id"]: debt for debt in debts.owed_by(run.state["ledger"], message["speaker"])}
        state = turns.agent_spoke(
            run.state, message["speaker"], settled=message["settled"], mentions=message["mentions"]
        )
        if message["text"]:
            ledger = debts.remember(run.state["ledger"], message, state["message_number"])
            state["ledger"] = {**ledger, "obligations": state["ledger"]["obligations"]}
        run.state = state
        answered = [owed[name]["turn"] for name in message["settled"] if name in owed]
        self._say(run, message, about=max(answered, default=None))

    def _say(
        self, run: Run, message: dict[str, Any], *, about: int | None = None, safety: str | None = None
    ) -> None:
        run.messages.append(message)
        if not message["text"]:
            line = {"type": "reply.skipped", "speaker": message["speaker"], "reason": "repeats_itself"}
            run.emit({**line, "state": run.state})
            return
        turn_id = next((item["turn_id"] for item in run.recent if item["number"] == about), None)
        run.emit(
            {
                "type": "reply.done",
                "speaker": message["speaker"],
                "text": message["text"],
                "obligation_ids": message["settled"],
                "reply_to_turn_id": turn_id,
                "quoted_turn_id": turn_id,
                "mentions": message["mentions"],
                "closing": run.state["stage"] in ("closing", "over") and message["speaker"] != "moderator",
                "safety": safety,
                "state": run.state,
            }
        )
        if message["speaker"] != "moderator":
            said = {"turn_id": "", "number": run.state["message_number"], "speaker": message["speaker"]}
            run.recent.append({**said, "text": message["text"]})

    async def _speak(self, run: Run, draft: Draft) -> None:
        """Sound comes after the words, in the voice of this agent, and may fail (GROUP-10, TURN-04)."""
        voices = run.request["voices"]
        if voices is None:
            return

        def emit(line: dict[str, Any]) -> None:
            run.emit({**line, "speaker": draft.agent})

        speaker = Speaker(self._tts, emit, voices[draft.agent], voices["speed"], run.request["language"])
        for index, sentence in enumerate(draft.kept):
            speaker.say(index, sentence)
        finished = asyncio.Event()
        finished.set()
        try:
            await speaker.play(finished)
        finally:
            await speaker.stop()
        items = [speaker.usage(self._voice["provider"], self._voice["model"])]
        run.emit({"type": "usage", "speaker": draft.agent, "items": items})

    # Delivery

    async def _run(self, run: Run) -> None:
        saver = await self._memory.saver()
        if saver is None:
            await self._graph.compile().ainvoke({}, context=run)
            return
        config: Any = {"configurable": {"thread_id": thread_id(run.request["debate_id"], "group")}}
        graph = self._graph.compile(checkpointer=saver)
        try:
            earlier: Any = (await graph.aget_state(config)).values
            if self._is_same(earlier, run):
                await self._replay(run, earlier["messages"])
                return
            await graph.ainvoke({}, config, context=run, durability="exit")
        except MemoryLost as error:
            log_event("memory.failed", level=logging.WARNING, error=error, outcome="error")
            if run.messages:
                # Everything was said and sent. Only the copy for a crash is missing.
                return
            await self._graph.compile().ainvoke({}, context=run)

    @staticmethod
    def _is_same(earlier: State, run: Run) -> bool:
        return (
            earlier.get("step_id") == run.request["step_id"]
            and earlier.get("number") == run.state["message_number"]
            and any(message["speaker"] in turns.AGENTS for message in earlier.get("messages", []))
        )

    async def _replay(self, run: Run, messages: list[dict[str, Any]]) -> None:
        """The same step again: what was bought is sent again, and the rules give the same state."""
        log_event("group.replayed", outcome="ok")
        runtime: Any = Runtime(context=run)
        await self._apply_event({}, runtime)
        for message in messages:
            if message["speaker"] in turns.AGENTS:
                self._take(run, message)
        run.speaker = turns.next_speaker(run.state)
        await self._hand_over({}, runtime)

    async def lines(self, request: Mapping[str, Any]) -> AsyncIterator[dict[str, Any]]:
        """One JSON object per line for Node. A failure after the first line is a line too."""
        queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
        recent = [dict(row) for row in request["recent_messages"]]
        run = Run(request, queue.put_nowait, dict(request["state"]), recent)

        async def work() -> None:
            try:
                await self._run(run)
                stage = run.state["stage"]
                after = stage if stage in ("closing", "over") else "user"
                queue.put_nowait({"type": "done", "next": after, "state": run.state})
            except ProviderError as error:
                log_event("model.failed", level=logging.WARNING, slot=SLOT, kind=error.kind, outcome="error")
                code = "PROVIDER_TIMEOUT" if error.kind == "timeout" else "LLM_FAILED"
                queue.put_nowait({"type": "error", "code": code, "retryable": error.kind != "refused"})
            except Exception as error:  # noqa: BLE001 - headers are sent, so a failure must travel as a line
                log_event("group.failed", level=logging.ERROR, error=error, outcome="error")
                queue.put_nowait({"type": "error", "code": "LLM_FAILED", "retryable": True})
            finally:
                queue.put_nowait(None)

        task = asyncio.create_task(work())
        try:
            while (line := await queue.get()) is not None:
                yield line
        finally:
            # A raised hand, or nobody listening: nothing more is bought.
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
