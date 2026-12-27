"""Verify that a request came from Node, recently, once, and unchanged (ARCH-02)."""

import hashlib
import hmac
import re
import time
from collections import OrderedDict
from collections.abc import Callable, Sequence
from typing import Literal

WINDOW_MS = 60_000
MAX_REMEMBERED = 100_000

Reason = Literal["missing", "malformed", "expired", "mismatch", "replayed"]


def sign(key: bytes, method: str, path: str, timestamp: str, body: bytes) -> str:
    text = "\n".join((method.upper(), path, timestamp, hashlib.sha256(body).hexdigest()))
    return "v1=" + hmac.new(key, text.encode(), hashlib.sha256).hexdigest()


class SignatureVerifier:
    """Remembers accepted signatures for the validity window, so a captured request cannot be sent again.

    The memory is per process. With more than one replica a replay could reach another one inside 60 s;
    the private network is the first defence, and ADR-0002 records this limit.
    """

    def __init__(
        self, keys: Sequence[bytes], now_ms: Callable[[], int] = lambda: time.time_ns() // 1_000_000
    ) -> None:
        if not keys:
            raise ValueError("At least one key is required")
        self._keys = tuple(keys)
        self._now_ms = now_ms
        self._seen: OrderedDict[str, int] = OrderedDict()

    def check(
        self, *, method: str, path: str, timestamp: str | None, signature: str | None, body: bytes
    ) -> Reason | None:
        """Return why the request is refused, or None when it is good."""
        if not timestamp or not signature:
            return "missing"
        if not re.fullmatch(r"[0-9]{13}", timestamp) or not re.fullmatch(r"v1=[0-9a-f]{64}", signature):
            return "malformed"
        now = self._now_ms()
        if abs(now - int(timestamp)) > WINDOW_MS:
            return "expired"
        # Compare against every key without stopping early, so timing says nothing about which key matched.
        matches = [
            hmac.compare_digest(sign(key, method, path, timestamp, body), signature) for key in self._keys
        ]
        if not any(matches):
            return "mismatch"
        return self._remember(signature, now, expires=int(timestamp) + WINDOW_MS)

    def _remember(self, signature: str, now: int, expires: int) -> Reason | None:
        while self._seen and (len(self._seen) >= MAX_REMEMBERED or next(iter(self._seen.values())) < now):
            self._seen.popitem(last=False)
        if signature in self._seen:
            return "replayed"
        self._seen[signature] = expires
        return None
