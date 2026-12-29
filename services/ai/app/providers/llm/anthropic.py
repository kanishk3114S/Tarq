"""Claude through the Messages API. Follows the documented contract; not yet run live (Phase 0B)."""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

import httpx
from pydantic import SecretStr

from app.providers.base import LLMChunk, LLMRequest, LLMResult, ProviderError
from app.providers.http import ProviderHttp, error_for
from app.providers.llm.schema import provider_schema
from app.providers.prices import cost_usd

URL = "https://api.anthropic.com/v1/messages"
API_VERSION = "2026-10-21"
# Current models think before they answer, inside the same token limit. Unused room costs nothing.
THINKING_ROOM = 4096


class AnthropicProvider:
    """Temperature is never sent: this API version refuses it. ``effort`` is the knob that remains."""

    def __init__(self, http: ProviderHttp, *, api_key: SecretStr, model: str, effort: str = "low") -> None:
        self._http = http
        self._key = api_key
        self._model = model
        self._effort = effort

    def _options(self, request: LLMRequest, *, stream: bool = False) -> dict[str, Any]:
        output: dict[str, Any] = {"effort": self._effort}
        if request.json_schema is not None:
            output["format"] = {"type": "json_schema", "schema": provider_schema(request.json_schema)}
        body: dict[str, Any] = {
            "model": self._model,
            "max_tokens": request.max_output_tokens + THINKING_ROOM,
            "system": request.system,
            "messages": [{"role": "user", "content": request.user}],
            "output_config": output,
        }
        if stream:
            body["stream"] = True
        headers = {"x-api-key": self._key.get_secret_value(), "anthropic-version": API_VERSION}
        return {"json": body, "headers": headers}

    async def generate(self, request: LLMRequest) -> LLMResult:
        body = await self._http.post(URL, **self._options(request))
        name = self._http.provider
        if body.get("stop_reason") == "refusal":
            raise ProviderError("refused", name)
        try:
            text = "".join(block["text"] for block in body["content"] if block["type"] == "text")
            used = (int(body["usage"]["input_tokens"]), int(body["usage"]["output_tokens"]))
        except (KeyError, TypeError, ValueError):
            raise ProviderError("malformed", name) from None
        # An answer cut off at the limit is half a JSON document.
        if body.get("stop_reason") != "end_turn" or not text:
            raise ProviderError("malformed", name)
        cost = cost_usd({f"llm.{self._model}.input": used[0], f"llm.{self._model}.output": used[1]})
        return LLMResult(text, *used, provider=name, model=self._model, cost_usd=cost)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMChunk]:
        """Text as it is written. Not retried here: the caller knows what was already shown."""
        name = self._http.provider
        self._http.acquire()
        broken = ProviderError("unavailable", name, retryable=True)
        failure: ProviderError | None = broken
        finished = False
        used: dict[str, int] = {}
        try:
            async with self._http.client.stream(
                "POST", URL, **self._options(request, stream=True)
            ) as response:
                if response.status_code != 200:
                    failure = error_for(response, name)
                    raise failure
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    event = json.loads(line[5:])
                    if event["type"] == "error":
                        raise broken
                    if event["type"] == "message_delta" and event["delta"].get("stop_reason") == "refusal":
                        failure = ProviderError("refused", name)
                        raise failure
                    if event["type"] == "message_start":
                        used["input"] = int(event["message"]["usage"]["input_tokens"])
                    if event["type"] == "message_delta" and "usage" in event:
                        used["output"] = int(event["usage"]["output_tokens"])
                    if event["type"] == "message_stop":
                        finished = True
                    if event["type"] == "content_block_delta" and event["delta"]["type"] == "text_delta":
                        yield LLMChunk(event["delta"]["text"])
            if not finished:
                raise broken
            failure = None
            if len(used) == 2:
                cost = cost_usd({f"llm.{self._model}.{kind}": count for kind, count in used.items()})
                yield LLMChunk("", LLMResult("", used["input"], used["output"], name, self._model, cost))
        except (httpx.TimeoutException, TimeoutError):
            failure = ProviderError("timeout", name, retryable=True)
            raise failure from None
        except httpx.HTTPError:
            raise broken from None
        except (KeyError, TypeError, ValueError):
            failure = ProviderError("malformed", name)
            raise failure from None
        except (GeneratorExit, asyncio.CancelledError):
            # The listener left. That is not the provider's fault.
            failure = None
            raise
        finally:
            self._http.record(failure)
