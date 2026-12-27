"""One breaker per provider (FAIL-01)."""

import time
from collections import deque
from collections.abc import Callable
from typing import Literal


class CircuitBreaker:
    """Opens at 50% failures over at least 20 calls in 60 s, then lets one call through after 30 s."""

    def __init__(
        self,
        *,
        window_s: float = 60,
        min_calls: int = 20,
        failure_ratio: float = 0.5,
        cooldown_s: float = 30,
        now: Callable[[], float] = time.monotonic,
    ) -> None:
        self._window_s = window_s
        self._min_calls = min_calls
        self._failure_ratio = failure_ratio
        self._cooldown_s = cooldown_s
        self._now = now
        self._calls: deque[tuple[float, bool]] = deque()
        self._opened_at: float | None = None
        self._probing = False

    @property
    def state(self) -> Literal["closed", "open", "half_open"]:
        if self._opened_at is None:
            return "closed"
        return "half_open" if self._now() - self._opened_at >= self._cooldown_s else "open"

    def try_acquire(self) -> bool:
        """Reserve permission to make one call."""
        state = self.state
        if state == "closed":
            return True
        if state == "open" or self._probing:
            return False
        self._probing = True
        return True

    def record(self, *, succeeded: bool) -> None:
        """Record how a permitted call ended."""
        now = self._now()
        if self._probing:
            self._probing = False
            self._calls.clear()
            self._opened_at = None if succeeded else now
            return
        while self._calls and now - self._calls[0][0] >= self._window_s:
            self._calls.popleft()
        self._calls.append((now, succeeded))
        failures = sum(not ok for _, ok in self._calls)
        if len(self._calls) >= self._min_calls and failures / len(self._calls) >= self._failure_ratio:
            self._opened_at = now
