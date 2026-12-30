"""Turns approved sentences into sound, in order, while the text is still being written (PRD 50)."""

import asyncio
import base64
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.core.logging import log_event
from app.providers.base import ProviderError, SynthesizedAudio, TTSProvider, TTSRequest
from app.providers.prices import cost_usd

MIN_CHARACTERS = 20
_SPOKEN = {
    "en": {
        "%": " percent",
        "&": " and ",
        "+": " plus ",
        "=": " equals ",
        "@": " at ",
        "₹": " rupees ",
        "$": " dollars ",
    },
    "hi": {
        "%": " प्रतिशत",
        "&": " और ",
        "+": " प्लस ",
        "=": " बराबर ",
        "@": " एट ",
        "₹": " रुपये ",
        "$": " डॉलर ",
    },
    "hi-Latn": {
        "%": " percent",
        "&": " aur ",
        "+": " plus ",
        "=": " barabar ",
        "@": " at ",
        "₹": " rupaye ",
        "$": " dollar ",
    },
}
_MONEY = re.compile(r"([₹$])\s?(\d+(?:[.,]\d+)*)")
_THOUSANDS = re.compile(r"(?<=\d),(?=\d)")


def spoken(text: str, language: str) -> str:
    """The words a voice should read, which are not always the ones on screen (TTS-02)."""
    result = _THOUSANDS.sub("", _MONEY.sub(r"\2 \1", text))
    for symbol, word in _SPOKEN[language].items():
        result = result.replace(symbol, word)
    return " ".join(result.split())


@dataclass(slots=True)
class Speaker:
    """``emit`` gets a line for each piece of sound. The first failure ends only the sound (TURN-04)."""

    tts: TTSProvider
    emit: Callable[[dict[str, Any]], None]
    voice: str
    speed: float
    language: str
    characters: int = 0
    failed: bool = False
    _waiting: list[tuple[int, str]] = field(default_factory=list)
    _tasks: list[tuple[int, asyncio.Task[SynthesizedAudio]]] = field(default_factory=list)

    def say(self, index: int, text: str) -> None:
        self._waiting.append((index, text))
        if sum(len(part) for _, part in self._waiting) >= MIN_CHARACTERS:
            self._start()

    def _start(self) -> None:
        if not self._waiting:
            return
        index = self._waiting[0][0]
        text = spoken(" ".join(part for _, part in self._waiting), self.language)
        self._waiting.clear()
        self.characters += len(text)
        request = TTSRequest(text=text, voice=self.voice, language=self.language, speed=self.speed)
        self._tasks.append((index, asyncio.create_task(self.tts.synthesize(request))))

    async def play(self, finished: asyncio.Event) -> None:
        """Hand over sound in the order it is spoken, until the text is finished."""
        position = 0
        while True:
            if position < len(self._tasks):
                if not await self._hand_over(*self._tasks[position]):
                    return
                position += 1
            elif finished.is_set():
                if not self._waiting:
                    return
                self._start()
            else:
                await asyncio.sleep(0.01)

    async def _hand_over(self, index: int, task: asyncio.Task[SynthesizedAudio]) -> bool:
        try:
            sound = await task
        except ProviderError as error:
            log_event("voice.failed", level=logging.WARNING, kind=error.kind, outcome="error")
            self.failed = True
            await self.stop()
            self.emit({"type": "audio.unavailable"})
            return False
        data = base64.b64encode(sound.data).decode()
        line = {"type": "audio", "index": index, "mime": sound.mime, "duration_ms": sound.duration_ms}
        self.emit({**line, "data_b64": data})
        return True

    async def stop(self) -> None:
        for _, task in self._tasks:
            task.cancel()
        await asyncio.gather(*(task for _, task in self._tasks), return_exceptions=True)

    def usage(self, provider: str, model: str) -> dict[str, Any]:
        return {
            "service": "tts",
            "units": self.characters,
            "unit": "characters",
            "provider": provider,
            "model": model,
            "cost_usd": 0.0 if provider in ("fake", "none") else cost_usd({f"tts.{model}": self.characters}),
            "calls": len(self._tasks),
        }
