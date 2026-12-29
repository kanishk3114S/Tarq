"""Provider interfaces (PRD 42). Debate code depends on these and never on a vendor SDK."""

from collections.abc import AsyncIterator
from dataclasses import asdict, dataclass, field
from typing import Any, Literal, Protocol

FailureKind = Literal["timeout", "rate_limited", "unavailable", "rejected", "refused", "malformed", "open"]


class ProviderError(RuntimeError):
    """A provider did not answer usefully. The message never holds what was sent or what came back."""

    def __init__(
        self,
        kind: FailureKind,
        provider: str,
        *,
        retryable: bool = False,
        retry_after_s: float | None = None,
        code: str | None = None,
    ) -> None:
        super().__init__(f"{provider}: {kind}")
        self.kind = kind
        self.provider = provider
        self.retryable = retryable
        self.retry_after_s = retry_after_s
        # The provider's own short name for the failure, never its message.
        self.code = code


@dataclass(frozen=True, slots=True)
class LLMRequest:
    """``json_schema`` asks for structured output. The caller still validates what comes back."""

    slot: str
    system: str = field(repr=False)
    user: str = field(repr=False)
    max_output_tokens: int
    temperature: float | None = None
    json_schema: dict[str, Any] | None = field(default=None, repr=False)


@dataclass(frozen=True, slots=True)
class LLMResult:
    """``cost_usd`` is None when no price is on file for the model."""

    text: str = field(repr=False)
    input_tokens: int
    output_tokens: int
    provider: str = "fake"
    model: str = "fake-llm-1"
    cost_usd: float | None = None


@dataclass(frozen=True, slots=True)
class LLMChunk:
    """``result`` comes with the last chunk and holds the counts. Its text is not repeated."""

    text: str = field(repr=False)
    result: LLMResult | None = field(default=None, repr=False)


@dataclass(frozen=True, slots=True)
class STTCapabilities:
    languages: tuple[str, ...]
    max_seconds: int
    word_timestamps: bool
    verbatim: bool
    confidence: bool


@dataclass(frozen=True, slots=True)
class STTRequest:
    """``roman`` is the person's choice of script for Hinglish (STT-03). It changes nothing in English."""

    audio: bytes = field(repr=False)
    mime: str
    language: str | None = None
    roman: bool = True
    keywords: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class TranscriptWord:
    text: str = field(repr=False)
    start_ms: int
    end_ms: int


@dataclass(frozen=True, slots=True)
class TranscriptSegment:
    id: str
    start_ms: int
    end_ms: int
    text: str = field(repr=False)
    confidence: float | None = None


@dataclass(frozen=True, slots=True)
class NormalizedTranscript:
    """One shape for every speech provider (PRD 49.2). What a provider cannot tell is None (STT-01)."""

    text: str = field(repr=False)
    language: str
    language_confidence: float | None
    segments: tuple[TranscriptSegment, ...]
    words: tuple[TranscriptWord, ...] | None
    audio_duration_ms: int
    provider: str
    model: str
    mode: str
    is_verbatim: bool

    @property
    def confidence(self) -> float | None:
        """Average over segments, weighted by their length. None if any segment has none."""
        rows = [(item.confidence, max(1, item.end_ms - item.start_ms)) for item in self.segments]
        known = [(value, length) for value, length in rows if value is not None]
        if not known or len(known) < len(rows):
            return None
        return sum(value * length for value, length in known) / sum(length for _, length in known)

    def as_contract(self) -> dict[str, Any]:
        value = asdict(self)
        value["segments"] = list(value["segments"])
        value["words"] = None if self.words is None else list(value["words"])
        return value


@dataclass(frozen=True, slots=True)
class TTSCapabilities:
    languages: tuple[str, ...]
    voices: tuple[str, ...]
    formats: tuple[str, ...]
    streaming: bool


@dataclass(frozen=True, slots=True)
class TTSRequest:
    text: str = field(repr=False)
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
    @property
    def capabilities(self) -> STTCapabilities: ...

    async def transcribe(self, request: STTRequest) -> NormalizedTranscript: ...


class TTSProvider(Protocol):
    @property
    def capabilities(self) -> TTSCapabilities: ...

    async def synthesize(self, request: TTSRequest) -> SynthesizedAudio: ...
