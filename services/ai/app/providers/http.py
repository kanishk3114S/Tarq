"""One guarded HTTP call for every live provider: timeout, retries, circuit breaker, safe logs (FAIL-01)."""

import asyncio
import logging
import random
import re
import time
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from app.core.circuit_breaker import CircuitBreaker
from app.core.logging import log_event
from app.providers.base import ProviderError

MAX_BACKOFF_S = 8.0
_CODE = re.compile(r"[a-z][a-z0-9_]{0,59}")


def _code(response: httpx.Response) -> str | None:
    """The short name in ``error.code``. The message beside it can repeat what was sent, so it is dropped."""
    try:
        code = response.json()["error"]["code"]
    except (ValueError, KeyError, TypeError):
        return None
    return code if isinstance(code, str) and _CODE.fullmatch(code) else None


def error_for(response: httpx.Response, provider: str) -> ProviderError:
    status, code = response.status_code, _code(response)
    try:
        wait: float | None = max(0.0, float(response.headers["retry-after"]))
    except (KeyError, ValueError):
        wait = None
    may_retry = response.headers.get("x-should-retry") != "false"
    if status == 429:
        return ProviderError("rate_limited", provider, retryable=may_retry, retry_after_s=wait, code=code)
    if status in (408, 409) or status >= 500:
        return ProviderError("unavailable", provider, retryable=may_retry, retry_after_s=wait, code=code)
    return ProviderError("rejected", provider, code=code)


class ProviderHttp:
    """Sends requests to one provider. Retries only what may work a second time."""

    def __init__(
        self,
        provider: str,
        *,
        timeout_s: float,
        retries: int,
        transport: httpx.AsyncBaseTransport | None = None,
        breaker: CircuitBreaker | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.provider = provider
        self.client = httpx.AsyncClient(timeout=timeout_s, transport=transport, follow_redirects=False)
        self._timeout_s = timeout_s
        self._retries = retries
        self._breaker = breaker or CircuitBreaker()
        self._sleep = sleep

    def acquire(self) -> None:
        """Refuse at once while the provider is known to be down."""
        if not self._breaker.try_acquire():
            raise ProviderError("open", self.provider)

    def record(self, error: ProviderError | None) -> None:
        # A request the provider refused as wrong says nothing about its health.
        self._breaker.record(succeeded=error is None or error.kind in ("rejected", "refused"))

    async def _once(self, url: str, options: dict[str, Any]) -> dict[str, Any]:
        self.acquire()
        failure: ProviderError | None = ProviderError("unavailable", self.provider, retryable=True)
        try:
            async with asyncio.timeout(self._timeout_s):
                response = await self.client.post(url, **options)
            if response.status_code != 200:
                failure = error_for(response, self.provider)
            else:
                body = response.json()
                if isinstance(body, dict):
                    failure = None
                    return body
                failure = ProviderError("malformed", self.provider, retryable=True)
        except (TimeoutError, httpx.TimeoutException):
            failure = ProviderError("timeout", self.provider, retryable=True)
        except httpx.HTTPError:
            failure = ProviderError("unavailable", self.provider, retryable=True)
        except ValueError:
            failure = ProviderError("malformed", self.provider, retryable=True)
        finally:
            self.record(failure)
        raise failure

    async def post(self, url: str, **options: Any) -> dict[str, Any]:  # noqa: ANN401
        """Return the JSON object of a successful answer, or raise ProviderError."""
        attempt = 0
        while True:
            started = time.perf_counter()
            try:
                body = await self._once(url, options)
            except ProviderError as error:
                attempt += 1
                backoff = min(MAX_BACKOFF_S, 0.5 * 2 ** (attempt - 1)) * random.uniform(0.75, 1.25)  # noqa: S311
                wait = backoff if error.retry_after_s is None else error.retry_after_s
                again = error.retryable and attempt <= self._retries and wait <= self._timeout_s
                log_event(
                    "provider.call",
                    level=logging.WARNING,
                    provider=self.provider,
                    outcome=error.kind,
                    code=error.code,
                    retry_after_s=error.retry_after_s,
                    attempt=attempt,
                    will_retry=again,
                    latency_ms=round((time.perf_counter() - started) * 1000),
                )
                if not again:
                    raise
                await self._sleep(wait)
            else:
                log_event(
                    "provider.call",
                    provider=self.provider,
                    attempt=attempt + 1,
                    latency_ms=round((time.perf_counter() - started) * 1000),
                )
                return body

    async def close(self) -> None:
        await self.client.aclose()
