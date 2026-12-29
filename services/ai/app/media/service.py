"""From an uploaded file to words, and from a kept recording to a file every browser plays."""

import logging
import time
from collections.abc import Mapping
from typing import Any

from app.core.logging import log_event
from app.media.container import container_of
from app.media.ffmpeg import PLAYBACK, SPEECH, Ffmpeg, Unreadable
from app.media.files import FileProblem, Files
from app.providers.base import NormalizedTranscript, ProviderError, STTProvider, STTRequest
from app.providers.prices import cost_usd
from app.providers.stt.audio import NotWav, read_wav
from app.providers.stt.routing import NoSpeech, transcribe

GRACE_MS = 1500
# The longest SOLO speech, ten minutes, half as long again with "More time" (A11Y-08), and some room.
MAX_SECONDS = 1000


class Media:
    def __init__(self, stt: STTProvider, options: Mapping[str, Any], files: Files, ffmpeg: Ffmpeg) -> None:
        self._stt = stt
        self._options = options
        self._files = files
        self._ffmpeg = ffmpeg

    async def transcribe(self, request: Mapping[str, Any]) -> dict[str, Any]:
        """Always returns a transcribe-result. Paid or not, ``usage`` says what the attempt cost."""
        started = time.perf_counter()
        try:
            audio, mime = await self._prepare(request)
            words = await transcribe(
                self._stt,
                STTRequest(audio, mime, request["language"], request["roman"], tuple(request["keywords"])),
            )
            result = self._ok(words, started)
        except NoSpeech:
            result = self._failed("NO_SPEECH_DETECTED")
        except (NotWav, Unreadable):
            result = self._failed("UNSUPPORTED_AUDIO")
        except TimeoutError:
            result = self._failed("PROVIDER_TIMEOUT", retryable=True)
        except FileProblem as error:
            result = self._failed(error.code, retryable=error.retryable)
        except ProviderError as error:
            code = "PROVIDER_TIMEOUT" if error.kind == "timeout" else "STT_FAILED"
            result = self._failed(code, retryable=error.kind not in ("rejected", "refused"))
        log_event(
            "speech.transcribed",
            level=logging.INFO if result["status"] == "ok" else logging.WARNING,
            outcome=result["status"],
            code=result["code"],
            latency_ms=round((time.perf_counter() - started) * 1000),
        )
        return result

    async def _prepare(self, request: Mapping[str, Any]) -> tuple[bytes, str]:
        """Check what it really is, then decode it so silence and length can be measured before paying."""
        data = await self._files.fetch(
            request["audio_url"], max_bytes=request["max_bytes"], checksum=request["checksum"]
        )
        mime = container_of(data)
        if mime is None or mime != request["mime_type"]:
            raise FileProblem("UNSUPPORTED_AUDIO")
        if mime != "audio/wav" and self._ffmpeg.available:
            data = await self._ffmpeg.convert(data, mime, SPEECH, max_seconds=request["max_seconds"])
            mime = "audio/wav"
        if mime == "audio/wav" and read_wav(data).duration_ms > request["max_seconds"] * 1000 + GRACE_MS:
            raise FileProblem("FILE_TOO_LARGE")
        return data, mime

    def _ok(self, words: NormalizedTranscript, started: float) -> dict[str, Any]:
        cost = 0.0 if words.provider == "fake" else cost_usd({f"stt.{words.model}": words.audio_duration_ms})
        return {
            "status": "ok",
            "code": None,
            "retryable": False,
            "transcript": words.as_contract(),
            "usage": {
                "provider": words.provider,
                "model": words.model,
                "seconds": round(words.audio_duration_ms / 1000, 3),
                "calls": max(1, -(-words.audio_duration_ms // (self._stt.capabilities.max_seconds * 1000))),
                "cost_usd": cost,
                "latency_ms": round((time.perf_counter() - started) * 1000),
            },
        }

    @staticmethod
    def _failed(code: str, *, retryable: bool = False) -> dict[str, Any]:
        return {"status": "failed", "code": code, "retryable": retryable, "transcript": None, "usage": None}

    async def playback(self, request: Mapping[str, Any]) -> dict[str, Any]:
        """STORE-02. ``unavailable`` where ffmpeg is not installed: the original is played instead."""
        nothing = {"mime_type": None, "size_bytes": None, "duration_ms": None}
        if not self._ffmpeg.available:
            return {"status": "unavailable", **nothing}
        try:
            data = await self._files.fetch(request["source_url"], max_bytes=request["max_bytes"])
            mime = container_of(data)
            if mime is None:
                return {"status": "failed", **nothing}
            wav = await self._ffmpeg.convert(data, mime, SPEECH, max_seconds=MAX_SECONDS)
            copy = await self._ffmpeg.convert(data, mime, PLAYBACK, max_seconds=MAX_SECONDS)
        except (FileProblem, Unreadable, TimeoutError):
            return {"status": "failed", **nothing}
        if not await self._files.store(request["target_url"], copy, "audio/mp4"):
            return {"status": "failed", **nothing}
        duration = read_wav(wav).duration_ms
        return {"status": "ok", "mime_type": "audio/mp4", "size_bytes": len(copy), "duration_ms": duration}
