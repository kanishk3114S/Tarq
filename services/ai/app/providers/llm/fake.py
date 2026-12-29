"""FAKE test double. Fixed text, or rule-based JSON when a schema is asked for. It calls nothing."""

import asyncio
import json
from collections.abc import AsyncIterator

from app.core.config import AppEnv
from app.providers.base import LLMChunk, LLMRequest, LLMResult, ProviderError
from app.providers.guard import refuse_in_production
from app.providers.llm.fake_answers import count, fake_answer
from app.providers.llm.fake_group import fake_agent, newest_of_person
from app.providers.llm.fake_opponent import fake_opponent

SENTENCES = (
    "This is the first test sentence, sent by a stand-in and not by a real opponent.",
    "The second one was saved before it was shown, so losing the connection cannot lose it.",
    "The third one ends the run, and it should appear exactly once.",
)

# Small enough that most sentences arrive in several parts, like from a real model.
PIECE = 24
MOST_PIECES = 40
# Words in what was said that make the stand-in slow or silent, so a test can see what happens then.
SLOW, SLOW_S = "slowthinker", 11.0
BROKEN = "lostthread"


class FakeLLMProvider:
    def __init__(self, app_env: AppEnv, *, delay_s: float = 0.0) -> None:
        refuse_in_production(app_env, "FakeLLMProvider")
        self._delay_s = delay_s

    @staticmethod
    async def _obey(said: str) -> None:
        if BROKEN in said:
            raise ProviderError("unavailable", "fake")
        if SLOW in said:
            await asyncio.sleep(SLOW_S)

    async def _discuss(self, request: LLMRequest) -> str:
        data = json.loads(request.user)
        await self._obey(newest_of_person(data).lower())
        return fake_agent(request.system, data)

    async def generate(self, request: LLMRequest) -> LLMResult:
        text = fake_answer(request.slot, request.user) if request.json_schema else None
        if request.slot == "group_agent" and request.json_schema:
            text = await self._discuss(request)
        text = text or " ".join(SENTENCES)
        # An answer that comes in one piece takes as long as one that is streamed, up to a limit.
        await asyncio.sleep(self._delay_s * min(len(text) / PIECE, MOST_PIECES))
        return LLMResult(text=text, input_tokens=count(request.user), output_tokens=count(text), cost_usd=0.0)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMChunk]:
        if request.json_schema is not None:
            newest = str(json.loads(request.user).get("newest_turn") or "").lower()
            await self._obey(newest)
            text = fake_opponent(request.system, request.user)
            for start in range(0, len(text), PIECE):
                await asyncio.sleep(self._delay_s)
                yield LLMChunk(text[start : start + PIECE])
            yield LLMChunk("", LLMResult("", count(request.user), count(text), cost_usd=0.0))
            return
        for sentence in SENTENCES:
            await asyncio.sleep(self._delay_s)
            yield LLMChunk(text=sentence)
