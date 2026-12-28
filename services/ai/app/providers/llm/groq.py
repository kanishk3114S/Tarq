"""Open models on Groq, made for its free plan."""

import json
import logging
from collections.abc import AsyncIterator
from typing import Any

from pydantic import SecretStr

from app.core.logging import log_event
from app.providers.base import LLMChunk, LLMRequest, LLMResult, ProviderError
from app.providers.http import ProviderHttp
from app.providers.llm.schema import strict_schema
from app.providers.prices import cost_usd

URL = "https://api.groq.com/openai/v1/chat/completions"
# These models think inside the same limit as the answer.
THINKING_ROOM = 2048
# With less room than this an answer would only be cut off, so nothing is sent.
MIN_ANSWER = 1500
# Groq's name for an answer that never became valid JSON, most often because the limit cut it off.
NOT_JSON = "json_validate_failed"


def estimate_tokens(text: str) -> int:
    """Rather too many than too few: a request over the limit per minute is refused as a whole."""
    plain = sum(character.isascii() for character in text)
    return plain // 3 + (len(text) - plain) + 1


class GroqProvider:
    """``tokens_per_minute`` counts the question together with the longest answer it allows."""

    def __init__(
        self,
        http: ProviderHttp,
        *,
        api_key: SecretStr,
        model: str,
        effort: str = "low",
        tokens_per_minute: int | None = None,
    ) -> None:
        self._http = http
        self._key = api_key
        self._model = model
        self._effort = effort
        self._per_minute = tokens_per_minute

    def _body(self, request: LLMRequest, facts: dict[str, Any]) -> dict[str, Any]:
        """The request. ``facts`` collects the sizes that explain a failure, and nothing that was said."""
        body: dict[str, Any] = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": request.system},
                {"role": "user", "content": request.user},
            ],
            "reasoning_effort": self._effort,
            "include_reasoning": False,
        }
        if request.temperature is not None:
            body["temperature"] = request.temperature
        if request.json_schema is not None:
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": request.slot,
                    "strict": True,
                    "schema": strict_schema(request.json_schema),
                },
            }
        wanted = request.max_output_tokens + THINKING_ROOM
        facts["wanted_max_completion_tokens"] = wanted
        if self._per_minute is not None:
            asked = json.dumps([body["messages"], body.get("response_format")], ensure_ascii=False)
            estimated = estimate_tokens(asked)
            room = self._per_minute - estimated
            facts.update(estimated_prompt_tokens=estimated, room=room)
            if room < min(MIN_ANSWER, wanted):
                raise ProviderError("rejected", self._http.provider)
            wanted = min(wanted, room)
        body["max_completion_tokens"] = facts["max_completion_tokens"] = wanted
        return body

    async def generate(self, request: LLMRequest) -> LLMResult:
        facts: dict[str, Any] = {"slot": request.slot, "model": self._model}
        try:
            return await self._generate(request, facts)
        except ProviderError as error:
            log_event(
                "llm.failed",
                level=logging.WARNING,
                outcome="error",
                error_kind=error.kind,
                code=error.code,
                retry_after_s=error.retry_after_s,
                **facts,
            )
            raise

    async def _generate(self, request: LLMRequest, facts: dict[str, Any]) -> LLMResult:
        name = self._http.provider
        headers = {"Authorization": f"Bearer {self._key.get_secret_value()}"}
        try:
            body = await self._http.post(URL, json=self._body(request, facts), headers=headers)
        except ProviderError as error:
            if error.code == NOT_JSON:
                raise ProviderError("malformed", name, code=error.code) from None
            raise
        try:
            choice = body["choices"][0]
            refused = choice["message"].get("refusal")
            text = choice["message"].get("content")
            finished = choice["finish_reason"] == "stop"
            used = (int(body["usage"]["prompt_tokens"]), int(body["usage"]["completion_tokens"]))
        except (KeyError, IndexError, TypeError, ValueError, AttributeError):
            raise ProviderError("malformed", name) from None
        facts.update(
            finish_reason=str(choice["finish_reason"])[:40], prompt_tokens=used[0], completion_tokens=used[1]
        )
        if refused:
            raise ProviderError("refused", name)
        # An answer cut off at the limit is half a JSON document.
        if not finished or not isinstance(text, str) or not text:
            raise ProviderError("malformed", name)
        cost = cost_usd({f"llm.{self._model}.input": used[0], f"llm.{self._model}.output": used[1]})
        return LLMResult(text, *used, provider=name, model=self._model, cost_usd=cost)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMChunk]:
        """Live answers arrive with DUO. The registry keeps Groq out of the slots that need them."""
        raise ProviderError("rejected", self._http.provider)
        yield LLMChunk("")
