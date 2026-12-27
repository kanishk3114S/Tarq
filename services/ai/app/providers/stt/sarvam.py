"""Sarvam speech to text. Built from the documented contract and not yet run against it (Phase 0B)."""

from pydantic import SecretStr

from app.providers.base import (
    NormalizedTranscript,
    ProviderError,
    STTCapabilities,
    STTRequest,
    TranscriptSegment,
    TranscriptWord,
)
from app.providers.http import ProviderHttp
from app.providers.stt.audio import NotWav, read_wav
from app.providers.stt.segments import segments_from_words

URL = "https://api.sarvam.ai/speech-to-text"
CODES = {"en": "en-IN", "hi": "hi-IN", "hi-Latn": "hi-IN"}


class SarvamSTTProvider:
    capabilities = STTCapabilities(
        languages=("en", "hi", "hi-Latn"),
        max_seconds=30,
        word_timestamps=True,
        verbatim=True,
        confidence=False,
    )

    def __init__(self, http: ProviderHttp, *, api_key: SecretStr, model: str) -> None:
        self._http = http
        self._key = api_key
        self._model = model

    async def transcribe(self, request: STTRequest) -> NormalizedTranscript:
        # Hinglish in Roman letters, or English words left in English inside Devanagari (STT-03).
        mode = "transcribe"
        if request.language == "hi-Latn":
            mode = "translit" if request.roman else "codemix"
        body = await self._http.post(
            URL,
            headers={"api-subscription-key": self._key.get_secret_value()},
            files={"file": ("audio", request.audio, request.mime)},
            data={
                "model": self._model,
                "mode": mode,
                "language_code": CODES.get(request.language or "", "unknown"),
                "timestamp_granularity": "word",
            },
        )
        try:
            text = str(body["transcript"]).strip()
            words = tuple(
                TranscriptWord(str(row["text"]), round(row["start"] * 1000), round(row["end"] * 1000))
                for row in body.get("words") or ()
            )
            confidence = body.get("language_probability")
            heard = "hi" if str(body.get("language_code") or "").startswith("hi") else "en"
        except (KeyError, TypeError, ValueError):
            raise ProviderError("malformed", self._http.provider) from None
        try:
            duration = read_wav(request.audio).duration_ms
        except NotWav:
            duration = words[-1].end_ms if words else 0
        whole = (TranscriptSegment("s1", 0, duration, text),) if text else ()
        return NormalizedTranscript(
            text=text,
            language=request.language or heard,
            language_confidence=None if confidence is None else float(confidence),
            segments=segments_from_words(words) or whole,
            words=words or None,
            audio_duration_ms=duration,
            provider=self._http.provider,
            model=self._model,
            mode=mode,
            is_verbatim=False,
        )
