"""Converts audio with ffmpeg: a fixed command, no shell, hard limits, nothing left behind (PRD 48)."""

import asyncio
import logging
import shutil
import tempfile
from pathlib import Path

from app.core.logging import log_event
from app.media.container import FFMPEG_FORMATS

TIME_LIMIT_S = 60
SPEECH = ("-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav")
PLAYBACK = ("-ac", "1", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "-f", "mp4")


class Unreadable(ValueError):
    """The file could not be decoded."""


class Ffmpeg:
    """``available`` is False where the program is not installed. Callers then go on without it."""

    def __init__(self, program: str | None = None) -> None:
        self._program = program or shutil.which("ffmpeg")

    @property
    def available(self) -> bool:
        return self._program is not None

    def command(
        self, source: Path, target: Path, mime: str, options: tuple[str, ...], seconds: int
    ) -> list[str]:
        """Every argument is ours. The format is forced and only local files may be opened."""
        if self._program is None:
            raise RuntimeError("ffmpeg is not installed")
        return [
            self._program, "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
            "-f", FFMPEG_FORMATS[mime], "-i", str(source), "-map", "0:a:0", "-vn", "-sn", "-dn",
            "-map_metadata", "-1", "-t", str(seconds), *options, "-y", str(target),
        ]  # fmt: skip

    async def convert(self, data: bytes, mime: str, options: tuple[str, ...], *, max_seconds: int) -> bytes:
        with tempfile.TemporaryDirectory(prefix="tarq-audio-") as folder:
            source, target = Path(folder) / "in", Path(folder) / "out"
            await asyncio.to_thread(source.write_bytes, data)
            process = await asyncio.create_subprocess_exec(
                *self.command(source, target, mime, options, max_seconds + 1),
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.DEVNULL,
            )
            try:
                async with asyncio.timeout(TIME_LIMIT_S):
                    status = await process.wait()
            except (TimeoutError, asyncio.CancelledError):
                process.kill()
                await process.wait()
                raise
            if status != 0:
                log_event("media.convert_failed", level=logging.WARNING, outcome="error")
                raise Unreadable("the audio could not be decoded")
            return await asyncio.to_thread(target.read_bytes)
