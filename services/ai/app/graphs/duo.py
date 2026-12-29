"""One turn of the DUO opponent (PRD 43.2): load, guard, answer, check, save. One model call."""

import asyncio
import logging
from collections.abc import AsyncIterator, Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.runtime import Runtime
from pymongo.errors import PyMongoError

from app.core.contracts import contract_issues, contract_schema
from app.core.logging import log_event
from app.duo import ledger as ledgers
from app.duo.guards import MIN_REPLY_WORDS, Guard
from app.duo.memory import Memory, thread_id
from app.duo.prompt import BLOCKS, opponent_messages
from app.duo.reading import ReplyReader
from app.duo.speech import Speaker
from app.evaluation.safety import needs_help
from app.prompts import data
from app.providers.base import LLMProvider, LLMRequest, LLMResult, ProviderError, TTSProvider

SLOT = "opponent"
CONTRACT = "duo-opponent-output"
MAX_CALLS = 2
FIRST_WORDS_S = 8.0
MOVES = tuple(contract_schema(CONTRACT)["properties"]["move"]["enum"])


class State(TypedDict, total=False):
    """What is worth keeping between turns. What people said stays with the request."""

    turn_id: str
    round: int
    text: str
    move: str
    evidence_ids: list[str]
    ledger: dict[str, Any]
    off_topic: bool
    safety: str | None


@dataclass(slots=True)
class Turn:
    """One request while it runs. Never saved."""

    request: Mapping[str, Any]
    max_words: int
    emit: Callable[[dict[str, Any]], None]
    say: Callable[[int, str], None] = field(default=lambda _index, _text: None)
    messages: tuple[str, str] = ("", "")
    guard: Guard | None = None
    output: dict[str, Any] = field(default_factory=dict)
    shown: int = 0
    calls: list[LLMResult] = field(default_factory=list)
    attempts: int = 0


class Opponent:
    """Give it providers and configuration once, then call ``lines`` for each turn."""

    def __init__(
        self,
        llm: LLMProvider,
        tts: TTSProvider,
        config: Mapping[str, Any],
        limits: Mapping[str, Any],
        memory: Memory,
    ) -> None:
        self._llm = llm
        self._tts = tts
        self._options = config["slots"][SLOT]
        self._voice = config["tts"]
        self._words = limits["duo"]["reply_words"]
        self._memory = memory
        self._graph = self._build()

    def _build(self) -> StateGraph[State, Turn, State, State]:
        graph = StateGraph(State, context_schema=Turn)
        for step in (
            self._load_context,
            self._guard_input,
            self._respond,
            self._guard_output,
            self._commit,
        ):
            graph.add_node(step.__name__.removeprefix("_"), step)  # type: ignore[call-overload]
        graph.add_edge(START, "load_context")
        graph.add_edge("load_context", "guard_input")
        graph.add_conditional_edges(
            "guard_input", lambda state: "commit" if state.get("safety") else "respond", ["commit", "respond"]
        )
        graph.add_edge("respond", "guard_output")
        graph.add_edge("guard_output", "commit")
        graph.add_edge("commit", END)
        return graph

    async def _load_context(self, _state: State, runtime: Runtime[Turn]) -> State:
        turn = runtime.context
        turn.messages = opponent_messages(turn.request, turn.max_words)
        return {
            "turn_id": turn.request["turn_id"],
            "round": turn.request.get("round", 0),
            "ledger": dict(turn.request.get("ledger") or ledgers.empty()),
            "text": "",
            "move": "clarify_prompt",
            "evidence_ids": [],
            "off_topic": False,
            "safety": None,
        }

    async def _guard_input(self, _state: State, runtime: Runtime[Turn]) -> State:
        """PRD 46.4: somebody in danger gets fixed, reviewed words and no argument. No model is asked."""
        request = runtime.context.request
        if not needs_help(request.get("user_text", "")):
            return {}
        log_event("duo.safety_stop", level=logging.WARNING, outcome="stopped")
        return {"safety": "needs_help", "text": data(BLOCKS)["needs_help"][request["language"]]}

    async def _respond(self, _state: State, runtime: Runtime[Turn]) -> State:
        turn = runtime.context
        turn.emit({"type": "stage", "stage": "generating_response"})
        while turn.attempts < MAX_CALLS:
            turn.attempts += 1
            turn.guard = self._new_guard(turn.request, turn.max_words)
            try:
                await self._ask(turn)
            except ProviderError as error:
                log_event("model.failed", level=logging.WARNING, slot=SLOT, kind=error.kind, outcome="error")
                # PRD 39: enough was said to stand on its own, so it stands.
                if turn.guard.words < MIN_REPLY_WORDS:
                    raise
            if turn.guard.words >= MIN_REPLY_WORDS:
                return {}
            log_event("reply.too_short", level=logging.WARNING, issues=turn.guard.dropped, outcome="rejected")
        raise ProviderError("malformed", self._options["provider"])

    def _new_guard(self, request: Mapping[str, Any], max_words: int) -> Guard:
        said = [request["proposition"], request["title"], request.get("user_text", "")]
        said += [turn["text"] for turn in request.get("recent_turns", [])]
        return Guard(max_words, list(request["evidence_pack"]), tuple(said))

    async def _ask(self, turn: Turn) -> None:
        """Read the answer as it is written and pass on each sentence that may be said."""
        if turn.guard is None:
            raise RuntimeError("an answer needs a guard")
        reader = ReplyReader()
        request = LLMRequest(
            slot=SLOT,
            system=turn.messages[0],
            user=turn.messages[1],
            max_output_tokens=self._options["max_output_tokens"],
            temperature=self._options["temperature"],
            json_schema=contract_schema(CONTRACT),
        )
        chunks = self._llm.stream(request)
        try:
            async with asyncio.timeout(self._options["timeout_ms"] / 1000):
                async for chunk in chunks:
                    if chunk.result is not None:
                        turn.calls.append(chunk.result)
                    for text in reader.feed(chunk.text):
                        turn.guard.take(text)
                        self._show(turn)
        except TimeoutError:
            raise ProviderError("timeout", self._options["provider"], retryable=True) from None
        turn.output = reader.value()

    @staticmethod
    def _show(turn: Turn) -> None:
        """Nothing appears before there is enough to keep, so nothing ever has to be taken back."""
        if turn.guard is None or turn.guard.words < MIN_REPLY_WORDS:
            return
        for index in range(turn.shown, len(turn.guard.kept)):
            turn.emit({"type": "reply.sentence", "index": index, "text": turn.guard.kept[index]})
            turn.say(index, turn.guard.kept[index])
        turn.shown = len(turn.guard.kept)

    async def _guard_output(self, _state: State, runtime: Runtime[Turn]) -> State:
        turn = runtime.context
        if turn.guard is None:
            raise RuntimeError("an answer needs a guard")
        output, known = turn.output, {str(item.get("id")) for item in turn.request["evidence_pack"]}
        if turn.guard.dropped:
            log_event("reply.trimmed", issues=turn.guard.dropped, outcome="trimmed")
        move = str(output.get("move"))
        ids = output.get("evidence_ids")
        return {
            "text": " ".join(turn.guard.kept),
            "move": move if move in MOVES else "attack_premise",
            "evidence_ids": [name for name in ids if name in known] if isinstance(ids, list) else [],
            "off_topic": output.get("off_topic") is True and "user_text" in turn.request,
        }

    async def _commit(self, state: State, runtime: Runtime[Turn]) -> State:
        turn = runtime.context
        if state["safety"]:
            turn.emit({"type": "reply.sentence", "index": 0, "text": state["text"]})
            return {}
        valid = not contract_issues(CONTRACT, turn.output)
        if not valid:
            log_event("model.malformed", level=logging.WARNING, slot=SLOT, outcome="malformed")
        update = turn.output["ledger_update"] if valid else None
        merged = ledgers.merge(state["ledger"], update, move=state["move"], turn=state["round"])
        return {"ledger": merged}

    async def _saved(self, graph: Any, config: dict[str, Any], turn_id: str) -> State | None:  # noqa: ANN401
        """The answer to this very turn, if it was finished before and only its delivery was lost."""
        values: State = (await graph.aget_state(config)).values
        return values if values.get("turn_id") == turn_id and values.get("text") else None

    async def _run(self, turn: Turn) -> State:
        saver = await self._memory.saver()
        config: dict[str, Any] = {"configurable": {"thread_id": thread_id(turn.request["debate_id"])}}
        if saver is None:
            return await self._answer(self._graph.compile(), {}, turn)
        graph = self._graph.compile(checkpointer=saver)
        try:
            if earlier := await self._saved(graph, config, turn.request["turn_id"]):
                log_event("duo.replayed", outcome="ok")
                turn.guard = Guard(10_000, [], (), kept=[earlier["text"]])
                turn.emit({"type": "reply.sentence", "index": 0, "text": earlier["text"]})
                turn.say(0, earlier["text"])
                return earlier
            return await self._answer(graph, config, turn)
        except PyMongoError as error:
            log_event("memory.failed", level=logging.WARNING, error=error, outcome="error")
            if turn.attempts:
                raise
            return await self._answer(self._graph.compile(), {}, turn)

    @staticmethod
    async def _answer(graph: Any, config: dict[str, Any], turn: Turn) -> State:  # noqa: ANN401
        # Saved once, at the end: a half finished answer is worth nothing and a write costs time.
        result: State = await graph.ainvoke({}, config, context=turn, durability="exit")
        return result

    def _usage(self, turn: Turn) -> list[dict[str, Any]]:
        costs = [call.cost_usd for call in turn.calls]
        known = [cost for cost in costs if cost is not None]
        total = round(sum(known), 8) if len(known) == turn.attempts else None
        name = turn.calls[-1] if turn.calls else None
        shared = {
            "service": "llm",
            "provider": name.provider if name else self._options["provider"],
            "model": name.model if name else self._options["model"],
            "calls": turn.attempts,
        }
        return [
            {
                **shared,
                "unit": "input_tokens",
                "units": sum(c.input_tokens for c in turn.calls),
                "cost_usd": total,
            },
            {
                **shared,
                "unit": "output_tokens",
                "units": sum(c.output_tokens for c in turn.calls),
                "cost_usd": None if total is None else 0.0,
            },
        ]

    async def _speak_and_answer(self, turn: Turn, voice: Mapping[str, Any] | None) -> None:
        """Text first, always. Sound follows and may fail."""
        if voice is None:
            await self._deliver(turn)
            return
        request = turn.request
        speaker = Speaker(self._tts, turn.emit, voice["id"], voice["speed"], request["language"])
        turn.say = speaker.say
        finished = asyncio.Event()
        playing = asyncio.create_task(speaker.play(finished))
        try:
            await self._deliver(turn)
            finished.set()
            await playing
        finally:
            playing.cancel()
            await speaker.stop()
        items = [speaker.usage(self._voice["provider"], self._voice["model"])]
        turn.emit({"type": "usage", "items": items})

    async def _deliver(self, turn: Turn) -> None:
        state = await self._run(turn)
        if turn.attempts:
            # Before the end of the text, so the budget of the whole debate counts it (CTX-02).
            turn.emit({"type": "usage", "items": self._usage(turn)})
        keys = ("text", "move", "evidence_ids", "ledger", "off_topic", "safety")
        turn.emit({"type": "reply.done", **{key: state[key] for key in keys}})  # type: ignore[literal-required]

    async def lines(self, request: Mapping[str, Any]) -> AsyncIterator[dict[str, Any]]:
        """One JSON object per line for Node (A.3). A failure after the first line is a line too."""
        queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
        turn = Turn(request, self._words[request["difficulty"]], queue.put_nowait)

        async def work() -> None:
            try:
                await self._speak_and_answer(turn, request["voice"])
                queue.put_nowait({"type": "done"})
            except ProviderError as error:
                code = "PROVIDER_TIMEOUT" if error.kind == "timeout" else "LLM_FAILED"
                queue.put_nowait({"type": "error", "code": code, "retryable": error.kind != "refused"})
            except Exception as error:  # noqa: BLE001 - headers are sent, so a failure must travel as a line
                log_event("duo.failed", level=logging.ERROR, error=error, outcome="error")
                queue.put_nowait({"type": "error", "code": "LLM_FAILED", "retryable": True})
            finally:
                queue.put_nowait(None)

        task = asyncio.create_task(work())
        try:
            while (line := await queue.get()) is not None:
                yield line
        finally:
            # Nobody listens any more, so nothing more is bought.
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
