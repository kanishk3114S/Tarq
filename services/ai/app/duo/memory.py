"""Where the live graph keeps what it knows between turns (PRD 43.4): its own database, for seven days."""

import asyncio
import logging
import time
from typing import Any

from langgraph.checkpoint.mongodb import MongoDBSaver
from pymongo import MongoClient
from pymongo.errors import PyMongoError

from app.core.config import Settings
from app.core.logging import log_event

# What can go wrong with it, for those who go on without it.
MemoryLost = PyMongoError

WAIT_MS = 2000
TRY_AGAIN_S = 30.0
LIVE_MODES = ("duo", "group")


def thread_id(debate_id: str, mode: str = "duo") -> str:
    """CKPT-02. Node makes the id from a debate that it has checked, never a browser."""
    return f"{mode}:{debate_id}"


class Memory:
    """Opened at the first debate. Without it a turn still works: Node sends everything that is needed."""

    def __init__(self, settings: Settings) -> None:
        self._uri = settings.checkpoint_mongodb_uri
        self._ttl = settings.checkpoint_ttl_seconds
        self._client: MongoClient[dict[str, Any]] | None = None
        self._saver: MongoDBSaver | None = None
        self._broken_until = 0.0
        self._lock = asyncio.Lock()

    def _open(self) -> MongoDBSaver:
        if self._client is None:
            self._client = MongoClient(
                self._uri.get_secret_value(), serverSelectionTimeoutMS=WAIT_MS, connect=False, tz_aware=True
            )
        name = self._client.get_default_database("tarq_checkpoints").name
        return MongoDBSaver(self._client, db_name=name, ttl=self._ttl)

    async def saver(self) -> MongoDBSaver | None:
        if self._saver is not None or time.monotonic() < self._broken_until:
            return self._saver
        async with self._lock:
            if self._saver is None:
                try:
                    self._saver = await asyncio.to_thread(self._open)
                except PyMongoError as error:
                    self._broken_until = time.monotonic() + TRY_AGAIN_S
                    log_event("memory.unavailable", level=logging.WARNING, error=error, outcome="error")
        return self._saver

    async def forget(self, debate_id: str) -> bool:
        """Delete everything about one debate. Raises when that cannot be done, so nobody believes it was."""
        saver = self._saver or await asyncio.to_thread(self._open)
        self._saver = saver
        for mode in LIVE_MODES:
            await saver.adelete_thread(thread_id(debate_id, mode))
        return True

    async def close(self) -> None:
        if self._client is not None:
            await asyncio.to_thread(self._client.close)
