"""FAKE test double. It returns fixed text and calls nothing."""

import asyncio
from collections.abc import AsyncIterator

from app.core.config import AppEnv
from app.providers.base import LLMChunk, LLMRequest, LLMResult
from app.providers.guard import refuse_in_production

SENTENCES = (
    "This is the first test sentence, sent by a stand-in and not by a real opponent.",
    "The second one was saved before it was shown, so losing the connection cannot lose it.",
    "The third one ends the run, and it should appear exactly once.",
)


class FakeLLMProvider:
    def __init__(self, app_env: AppEnv, *, delay_s: float = 0.0) -> None:
        refuse_in_production(app_env, "FakeLLMProvider")
        self._delay_s = delay_s

    async def generate(self, request: LLMRequest) -> LLMResult:
        text = " ".join(SENTENCES)
        return LLMResult(text=text, input_tokens=len(request.user.split()), output_tokens=len(text.split()))

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMChunk]:
        for sentence in SENTENCES:
            await asyncio.sleep(self._delay_s)
            yield LLMChunk(text=sentence)
