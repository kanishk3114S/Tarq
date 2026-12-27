"""Sarvam text to speech. Built from the documented contract and not yet run against it (Phase 0B)."""

import base64
import binascii

from pydantic import SecretStr

from app.providers.base import ProviderError, SynthesizedAudio, TTSCapabilities, TTSRequest
from app.providers.http import ProviderHttp
from app.providers.stt.audio import NotWav, read_wav

URL = "https://api.sarvam.ai/text-to-speech"
CODES = {"en": "en-IN", "hi": "hi-IN", "hi-Latn": "hi-IN"}
SAMPLE_RATE = 24000


class SarvamTTSProvider:
    capabilities = TTSCapabilities(
        languages=("en", "hi", "hi-Latn"),
        voices=("simran_en_customer", "aparna_hi_customer"),
        formats=("audio/wav",),
        streaming=False,
    )

    def __init__(self, http: ProviderHttp, *, api_key: SecretStr, model: str) -> None:
        self._http = http
        self._key = api_key
        self._model = model

    async def synthesize(self, request: TTSRequest) -> SynthesizedAudio:
        if request.voice not in self.capabilities.voices or request.language not in CODES:
            raise ProviderError("rejected", self._http.provider)
        body = await self._http.post(
            URL,
            headers={"api-subscription-key": self._key.get_secret_value()},
            json={
                "text": request.text,
                "language_code": CODES[request.language],
                "model": self._model,
                "speaker": request.voice,
                "pace": min(2.0, max(0.5, request.speed)),
                "speech_sample_rate": SAMPLE_RATE,
                "output_audio_codec": "wav",
            },
        )
        try:
            data = base64.b64decode(body["audios"][0], validate=True)
            duration = read_wav(data).duration_ms
        except (KeyError, IndexError, TypeError, binascii.Error, NotWav):
            raise ProviderError("malformed", self._http.provider) from None
        return SynthesizedAudio(data=data, mime="audio/wav", duration_ms=duration)
