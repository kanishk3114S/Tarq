"""FAKE test double. It returns a fixed transcript and never opens the audio."""

from app.core.config import AppEnv
from app.providers.base import NormalizedTranscript, STTCapabilities, STTRequest
from app.providers.guard import refuse_in_production


class FakeSTTProvider:
    capabilities = STTCapabilities(
        languages=("en", "hi", "hi-Latn"),
        max_seconds=600,
        word_timestamps=False,
        verbatim=True,
        confidence=False,
    )

    def __init__(self, app_env: AppEnv) -> None:
        refuse_in_production(app_env, "FakeSTTProvider")

    async def transcribe(self, request: STTRequest) -> NormalizedTranscript:
        return NormalizedTranscript(
            text="This is a fixed test transcript.",
            language=request.language or "en",
            confidence=None,
            duration_ms=2000,
        )
