"""Internal routes (PRD 41.3). Only Node can reach them, and only with a valid signature."""

import logging
from collections.abc import AsyncIterator
from typing import Any, NoReturn

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from app.api.models import (
    DoneLine,
    ErrorLine,
    SentenceLine,
    SkeletonStreamRequest,
    StageLine,
    Strict,
    TopicCheckRequest,
)
from app.core.config import AppEnv
from app.core.errors import AppError
from app.core.logging import log_event
from app.providers.base import LLMRequest
from app.providers.llm.fake import FakeLLMProvider
from app.topics.check import SLOT, check_topic

PACE_SECONDS = {"normal": 0.35, "slow": 1.5}

health = APIRouter(prefix="/health")
internal = APIRouter(prefix="/internal/v1")


@health.get("/live")
async def live() -> dict[str, str]:
    return {"status": "ok"}


@health.get("/ready")
async def ready() -> dict[str, str]:
    """Signed, unlike liveness. Providers and configuration were checked before the port opened."""
    return {"status": "ok"}


def _line(model: Strict) -> bytes:
    return model.model_dump_json().encode() + b"\n"


async def _skeleton_lines(body: SkeletonStreamRequest, app_env: AppEnv) -> AsyncIterator[bytes]:
    provider = FakeLLMProvider(app_env, delay_s=PACE_SECONDS[body.pace])
    request = LLMRequest(slot="opponent", system="", user="", max_output_tokens=700)
    yield _line(StageLine())
    try:
        index = 0
        async for chunk in provider.stream(request):
            # The worker already saved the finished ones, so a resumed run does not pay for them twice.
            if index >= body.resume_from_index:
                yield _line(SentenceLine(index=index, text=chunk.text))
            index += 1
    except Exception as error:  # noqa: BLE001 - headers are sent, so a failure must travel as a line
        log_event("skeleton.failed", level=logging.ERROR, error=error, turn_id=body.job_id, outcome="error")
        yield _line(ErrorLine())
        return
    yield _line(DoneLine())
    log_event("skeleton.streamed", turn_id=body.job_id, resumed_from=body.resume_from_index)


@internal.post("/skeleton/stream")
async def skeleton_stream(body: SkeletonStreamRequest, request: Request) -> StreamingResponse:
    """Three fixed sentences from the fake provider. This is the Phase 0 wiring proof, not a feature."""
    settings = request.app.state.settings
    if settings.app_env == "production":
        raise AppError("NOT_FOUND", "There is nothing here.")
    return StreamingResponse(_skeleton_lines(body, settings.app_env), media_type="application/x-ndjson")


@internal.post("/topic/check")
async def topic_check(body: TopicCheckRequest, request: Request) -> dict[str, Any]:
    providers = request.app.state.providers
    result = await check_topic(body.text, body.language, providers.llm[SLOT], providers.slots[SLOT])
    log_event("topic.checked", result=result["result"], reason=result["reason"])
    return result


async def not_built_yet() -> NoReturn:
    """The path is reserved by contract. It refuses instead of returning something made up."""
    raise AppError("MODE_DISABLED", "This part of TARQ is not built yet.")


for path in (
    "/transcribe",
    "/duo/open",
    "/duo/turn",
    "/group/next",
    "/evaluate",
    "/repair",
    "/media/playback",
):
    internal.add_api_route(path, not_built_yet, methods=["POST"], response_model=None)
internal.add_api_route("/threads/{debate_id}", not_built_yet, methods=["DELETE"], response_model=None)
