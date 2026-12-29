"""Speech, live debates and evaluations (PRD 41.3). Bodies are checked against the shared contracts."""

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from app.core.contracts import contract_issues
from app.core.errors import AppError, error_response
from app.core.logging import log_event
from app.duo.memory import MemoryLost

live = APIRouter(prefix="/internal/v1")
NDJSON = "application/x-ndjson"


class Invalid(Exception):
    def __init__(self, issues: list[dict[str, str]]) -> None:
        super().__init__("the request does not match its contract")
        self.issues = issues


async def checked(request: Request, contract: str) -> dict[str, Any]:
    try:
        body = await request.json()
    except ValueError:
        raise Invalid([{"field": "", "issue": "json"}]) from None
    if issues := contract_issues(contract, body):
        raise Invalid(issues)
    value: dict[str, Any] = body
    return value


async def on_invalid(_: Request, error: Exception) -> Any:  # noqa: ANN401
    issues = error.issues if isinstance(error, Invalid) else []
    return error_response("VALIDATION_ERROR", "The request does not match its contract.", details=issues)


def line(value: dict[str, Any]) -> bytes:
    return json.dumps(value, ensure_ascii=False).encode() + b"\n"


@live.post("/transcribe")
async def transcribe(request: Request) -> dict[str, Any]:
    body = await checked(request, "transcribe-request")
    result: dict[str, Any] = await request.app.state.media.transcribe(body)
    return result


@live.post("/media/playback")
async def playback(request: Request) -> dict[str, Any]:
    body = await checked(request, "media-playback-request")
    result: dict[str, Any] = await request.app.state.media.playback(body)
    return result


async def _evaluation_lines(evaluator: Any, body: dict[str, Any]) -> AsyncIterator[bytes]:  # noqa: ANN401
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

    async def work() -> None:
        try:
            result = await evaluator.run(
                body, lambda stage: queue.put_nowait({"type": "stage", "stage": stage})
            )
            queue.put_nowait({"type": "result", "result": result})
        except Exception as error:  # noqa: BLE001 - headers are sent, so a failure must travel as a line
            log_event("evaluation.crashed", level=logging.ERROR, error=error, outcome="error")
            queue.put_nowait({"type": "error", "code": "EVALUATION_FAILED", "retryable": True})
        finally:
            queue.put_nowait(None)

    task = asyncio.create_task(work())
    try:
        while (item := await queue.get()) is not None:
            yield line(item)
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


@live.post("/evaluate")
async def evaluate(request: Request) -> StreamingResponse:
    body = await checked(request, "evaluation-request")
    return StreamingResponse(_evaluation_lines(request.app.state.evaluator, body), media_type=NDJSON)


@live.post("/repair")
async def repair(request: Request) -> dict[str, Any]:
    body = await checked(request, "repair-request")
    result: dict[str, Any] = await request.app.state.second_look.repair(body)
    return result


@live.post("/fairness")
async def fairness(request: Request) -> dict[str, Any]:
    body = await checked(request, "fairness-request")
    result: dict[str, Any] = await request.app.state.second_look.fairness(body)
    return result


async def _live(request: Request, contract: str, speaker: Any) -> StreamingResponse:  # noqa: ANN401
    body = await checked(request, contract)

    async def lines() -> AsyncIterator[bytes]:
        async for item in speaker.lines(body):
            yield line(item)

    return StreamingResponse(lines(), media_type=NDJSON)


@live.post("/duo/open")
async def duo_open(request: Request) -> StreamingResponse:
    return await _live(request, "duo-open-request", request.app.state.opponent)


@live.post("/duo/turn")
async def duo_turn(request: Request) -> StreamingResponse:
    return await _live(request, "duo-turn-request", request.app.state.opponent)


@live.post("/group/next")
async def group_next(request: Request) -> StreamingResponse:
    return await _live(request, "group-next-request", request.app.state.discussion)


@live.delete("/threads/{debate_id}")
async def forget_thread(debate_id: str, request: Request) -> dict[str, bool]:
    try:
        return {"deleted": await request.app.state.memory.forget(debate_id)}
    except MemoryLost as error:
        log_event("memory.delete_failed", level=logging.WARNING, error=error, outcome="error")
        raise AppError("SERVICE_UNAVAILABLE", "The memory could not be deleted.", retryable=True) from None
