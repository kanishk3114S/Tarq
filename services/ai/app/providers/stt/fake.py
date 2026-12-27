"""FAKE test double. It returns a fixed transcript and never listens to the audio."""

from app.core.config import AppEnv
from app.providers.base import NormalizedTranscript, STTCapabilities, STTRequest, TranscriptSegment
from app.providers.guard import refuse_in_production

TEXT = "This is a fixed test transcript."
DURATION_MS = 2000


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
            text=TEXT,
            language=request.language or "en",
            language_confidence=None,
            segments=(TranscriptSegment("s1", 0, DURATION_MS, TEXT),),
            words=None,
            audio_duration_ms=DURATION_MS,
            provider="fake",
            model="fake-stt-1",
            mode="fixed",
            is_verbatim=True,
        )
