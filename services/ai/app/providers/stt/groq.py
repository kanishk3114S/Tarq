"""Whisper on Groq. Built from the documented contract and not yet run against it."""

import math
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

URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MAX_BYTES = 25_000_000
MAX_KEYWORDS = 20
# Whisper has no setting for Hinglish. It follows the style of the text it is given.
ROMAN_STYLE = "Mujhe lagta hai yeh rule fair nahi hai, because students ko choice milni chahiye."
# Whisper writes sentences nobody said when it hears silence. Its authors use these two limits.
SILENT = 0.6
UNSURE = -1.0


def _ms(seconds: float) -> int:
    return round(float(seconds) * 1000)


class GroqSTTProvider:
    capabilities = STTCapabilities(
        languages=("en", "hi", "hi-Latn"),
        max_seconds=240,
        word_timestamps=True,
        verbatim=False,
        confidence=True,
    )

    def __init__(self, http: ProviderHttp, *, api_key: SecretStr, model: str) -> None:
        self._http = http
        self._key = api_key
        self._model = model

    async def transcribe(self, request: STTRequest) -> NormalizedTranscript:
        if len(request.audio) > MAX_BYTES:
            raise ProviderError("rejected", self._http.provider)
        roman = request.language == "hi-Latn" and request.roman
        hints = [ROMAN_STYLE] if roman else []
        if request.keywords:
            hints.append(", ".join(request.keywords[:MAX_KEYWORDS]))
        data: dict[str, Any] = {
            "model": self._model,
            "response_format": "verbose_json",
            "timestamp_granularities[]": ["segment", "word"],
            "temperature": "0",
        }
        if request.language is not None:
            data["language"] = "en" if request.language == "en" else "hi"
        if hints:
            data["prompt"] = " ".join(hints)
        ending = request.mime.partition(";")[0].rpartition("/")[2].removeprefix("x-") or "wav"
        body = await self._http.post(
            URL,
            headers={"Authorization": f"Bearer {self._key.get_secret_value()}"},
            files={"file": (f"audio.{ending}", request.audio, request.mime)},
            data=data,
        )
        try:
            return self._read(body, request, "roman" if roman else data.get("language", "auto"))
        except (KeyError, TypeError, ValueError, OverflowError):
            raise ProviderError("malformed", self._http.provider) from None

    def _read(self, body: dict[str, Any], request: STTRequest, mode: str) -> NormalizedTranscript:
        rows = [
            row
            for row in body["segments"]
            if str(row["text"]).strip()
            and not (float(row["no_speech_prob"]) > SILENT and float(row["avg_logprob"]) < UNSURE)
        ]
        segments = tuple(
            TranscriptSegment(
                f"s{number}",
                _ms(row["start"]),
                _ms(row["end"]),
                str(row["text"]).strip(),
                min(1.0, math.exp(float(row["avg_logprob"]))),
            )
            for number, row in enumerate(rows, start=1)
        )
        words = tuple(
            TranscriptWord(str(row["word"]).strip(), _ms(row["start"]), _ms(row["end"]))
            for row in body.get("words") or ()
            if any(
                float(part["start"]) <= (float(row["start"]) + float(row["end"])) / 2 <= float(part["end"])
                for part in rows
            )
        )
        text = " ".join(segment.text for segment in segments)
        heard = "hi" if script_of(text) == "devanagari" else "en"
        return NormalizedTranscript(
            text=text,
            language=request.language or heard,
            language_confidence=None,
            segments=segments,
            words=words or None,
            audio_duration_ms=_ms(body["duration"]),
            provider=self._http.provider,
            model=self._model,
            mode=mode,
            is_verbatim=False,
        )
