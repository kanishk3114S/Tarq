"""FAKE test double. It returns a silent WAV whose length follows the text."""

import io
import wave

from app.core.config import AppEnv
from app.providers.base import ProviderError, SynthesizedAudio, TTSCapabilities, TTSRequest
from app.providers.guard import refuse_in_production

SAMPLE_RATE = 8000
MS_PER_CHARACTER = 60
# A sentence with this word gets no voice, so a test can see what happens then.
LOST = "voicefail"


class FakeTTSProvider:
    capabilities = TTSCapabilities(
        languages=("en", "hi", "hi-Latn"), voices=("fake-voice",), formats=("audio/wav",), streaming=False
    )

    def __init__(self, app_env: AppEnv) -> None:
        refuse_in_production(app_env, "FakeTTSProvider")

    async def synthesize(self, request: TTSRequest) -> SynthesizedAudio:
        if LOST in request.text.lower():
            raise ProviderError("rejected", "fake")
        duration_ms = max(1, len(request.text)) * MS_PER_CHARACTER
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as audio:
            audio.setnchannels(1)
            audio.setsampwidth(2)
            audio.setframerate(SAMPLE_RATE)
            audio.writeframes(b"\x00\x00" * (SAMPLE_RATE * duration_ms // 1000))
        return SynthesizedAudio(data=buffer.getvalue(), mime="audio/wav", duration_ms=duration_ms)
