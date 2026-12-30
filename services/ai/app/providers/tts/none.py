"""Honest 'no voice provider' option. Never a stand-in, never produces sound (PRD 42, TTS-01)."""

from typing import Any

from app.core.config import ConfigError
from app.providers.base import ProviderError, SynthesizedAudio, TTSCapabilities, TTSRequest


class NoneTTSProvider:
    capabilities = TTSCapabilities(languages=(), voices=(), formats=(), streaming=False)

    def __init__(self, voices: list[dict[str, Any]]) -> None:
        if voices:
            raise ConfigError(["tts provider 'none' cannot be used while config/voices.json lists voices"])

    async def synthesize(self, request: TTSRequest) -> SynthesizedAudio:
        raise ProviderError("unavailable", "none")
