"""Fetches and stores audio through signed addresses that Node made. Size and checksum are checked here."""

import hashlib
import logging

import httpx

from app.core.logging import log_event

TIMEOUT_S = 10.0
TRIES = 3


class FileProblem(RuntimeError):
    """``code`` is one of the contract's codes. The address never appears in a message or a log."""

    def __init__(self, code: str, *, retryable: bool = False) -> None:
        super().__init__(code)
        self.code = code
        self.retryable = retryable


class Files:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._client = httpx.AsyncClient(timeout=TIMEOUT_S, transport=transport, follow_redirects=False)

    async def fetch(self, url: str, *, max_bytes: int, checksum: str | None = None) -> bytes:
        data: bytes | None = None
        for attempt in range(1, TRIES + 1):
            try:
                data = await self._read(url, max_bytes)
                break
            except httpx.HTTPError as error:
                kind = type(error).__name__
            # Outside the handler: the error itself holds the signed address.
            log_event("storage.read_failed", level=logging.WARNING, attempt=attempt, kind=kind)
        if data is None:
            raise FileProblem("STT_FAILED", retryable=True)
        if checksum is not None and hashlib.sha256(data).hexdigest() != checksum:
            raise FileProblem("UNSUPPORTED_AUDIO")
        return data

    async def _read(self, url: str, max_bytes: int) -> bytes:
        chunks = bytearray()
        async with self._client.stream("GET", url) as response:
            response.raise_for_status()
            async for chunk in response.aiter_bytes():
                chunks += chunk
                if len(chunks) > max_bytes:
                    raise FileProblem("FILE_TOO_LARGE")
        return bytes(chunks)

    async def store(self, url: str, data: bytes, mime: str) -> bool:
        try:
            response = await self._client.put(url, content=data, headers={"content-type": mime})
            return response.is_success
        except httpx.HTTPError:
            return False

    async def close(self) -> None:
        await self._client.aclose()
