"""Sends a slot's work to its fallback slot when the first provider cannot answer (PRD 42.1)."""

import logging
from collections.abc import AsyncIterator

from app.core.logging import log_event
from app.providers.base import LLMChunk, LLMProvider, LLMRequest, LLMResult, ProviderError


class FallbackLLMProvider:
    def __init__(self, first: LLMProvider, second: LLMProvider) -> None:
        self._first = first
        self._second = second

    async def generate(self, request: LLMRequest) -> LLMResult:
        try:
            return await self._first.generate(request)
        except ProviderError as error:
            log_event("provider.fallback", level=logging.WARNING, slot=request.slot, outcome=error.kind)
            return await self._second.generate(request)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMChunk]:
        """Falls back only before the first words. After that a second voice would contradict the first."""
        started = False
        try:
            async for chunk in self._first.stream(request):
                started = True
                yield chunk
        except ProviderError as error:
            if started:
                raise
            log_event("provider.fallback", level=logging.WARNING, slot=request.slot, outcome=error.kind)
            async for chunk in self._second.stream(request):
                yield chunk
