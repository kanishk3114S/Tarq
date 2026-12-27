"""Deepgram speech to text. Built from the documented contract and not yet run against it (Phase 0B)."""

from typing import Any

from pydantic import SecretStr

from app.core.text import script_of
from app.providers.base import (
    NormalizedTranscript,
    ProviderError,
    STTCapabilities,
    STTRequest,
    TranscriptSegment,
    TranscriptWord,
)
from app.providers.http import ProviderHttp

URL = "https://api.deepgram.com/v1/listen"
MAX_KEYWORDS = 20


def _ms(seconds: float) -> int:
    return round(seconds * 1000)


class DeepgramSTTProvider:
    capabilities = STTCapabilities(
        languages=("en", "hi", "hi-Latn"),
        max_seconds=600,
        word_timestamps=True,
        verbatim=True,
        confidence=True,
    )

    def __init__(self, http: ProviderHttp, *, api_key: SecretStr, model: str) -> None:
        self._http = http
        self._key = api_key
        self._model = model

    async def transcribe(self, request: STTRequest) -> NormalizedTranscript:
        # One language when it is certain, several when Hindi and English may mix.
        language = request.language if request.language in ("en", "hi") else "multi"
        params: list[tuple[str, str]] = [
            ("model", self._model),
            ("language", language),
            ("utterances", "true"),
            ("filler_words", "true"),
            ("punctuate", "true"),
            *(("keyterm", word) for word in request.keywords[:MAX_KEYWORDS]),
        ]
        body = await self._http.post(
            URL,
            params=params,
            headers={"Authorization": f"Token {self._key.get_secret_value()}", "Content-Type": request.mime},
            content=request.audio,
        )
        try:
            return self._read(body, request, language)
        except (KeyError, IndexError, TypeError, ValueError):
            raise ProviderError("malformed", self._http.provider) from None

    def _read(self, body: dict[str, Any], request: STTRequest, mode: str) -> NormalizedTranscript:
        best = body["results"]["channels"][0]["alternatives"][0]
        text = str(best["transcript"]).strip()
        heard = (
            "hi"
            if script_of(text) == "devanagari"
            else "hi-Latn"
            if "hi" in best.get("languages", ())
            else "en"
        )
        return NormalizedTranscript(
            text=text,
            language=request.language or heard,
            language_confidence=None,
            segments=tuple(
                TranscriptSegment(
                    f"s{number}",
                    _ms(row["start"]),
                    _ms(row["end"]),
                    str(row["transcript"]),
                    float(row["confidence"]),
                )
                for number, row in enumerate(body["results"].get("utterances") or (), start=1)
            ),
            words=tuple(
                TranscriptWord(str(row["word"]), _ms(row["start"]), _ms(row["end"]))
                for row in best.get("words", ())
            )
            or None,
            audio_duration_ms=_ms(body["metadata"]["duration"]),
            provider=self._http.provider,
            model=self._model,
            mode=mode,
            is_verbatim=True,
        )
