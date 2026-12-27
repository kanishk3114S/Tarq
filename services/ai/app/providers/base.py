"""Provider interfaces (PRD 42). Debate code depends on these and never on a vendor SDK."""

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Protocol


@dataclass(frozen=True, slots=True)
class LLMRequest:
    slot: str
    system: str
    user: str
    max_output_tokens: int
    temperature: float | None = None


@dataclass(frozen=True, slots=True)
class LLMResult:
    text: str
    input_tokens: int
    output_tokens: int


@dataclass(frozen=True, slots=True)
class LLMChunk:
    text: str


@dataclass(frozen=True, slots=True)
class STTCapabilities:
    languages: tuple[str, ...]
    max_seconds: int
    word_timestamps: bool
    verbatim: bool
    confidence: bool


@dataclass(frozen=True, slots=True)
class STTRequest:
    audio_url: str
    language: str | None = None


@dataclass(frozen=True, slots=True)
class NormalizedTranscript:
    text: str
    language: str
    confidence: float | None
    duration_ms: int


@dataclass(frozen=True, slots=True)
class TTSCapabilities:
    languages: tuple[str, ...]
    voices: tuple[str, ...]
    formats: tuple[str, ...]
    streaming: bool


@dataclass(frozen=True, slots=True)
class TTSRequest:
    text: str
    voice: str
    language: str
    speed: float = 1.0


@dataclass(frozen=True, slots=True)
class SynthesizedAudio:
    data: bytes = field(repr=False)
    mime: str
    duration_ms: int


class LLMProvider(Protocol):
    async def generate(self, request: LLMRequest) -> LLMResult: ...

    def stream(self, request: LLMRequest) -> AsyncIterator[LLMChunk]: ...


class STTProvider(Protocol):
    capabilities: STTCapabilities

    async def transcribe(self, request: STTRequest) -> NormalizedTranscript: ...


class TTSProvider(Protocol):
    capabilities: TTSCapabilities

    async def synthesize(self, request: TTSRequest) -> SynthesizedAudio: ...
