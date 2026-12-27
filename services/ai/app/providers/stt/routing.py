"""Chooses how to transcribe by length: one request, or pieces joined again (PRD 49.1)."""

import asyncio
from dataclasses import replace

from app.core.text import normalise
from app.providers.base import (
    NormalizedTranscript,
    ProviderError,
    STTProvider,
    STTRequest,
    TranscriptSegment,
    TranscriptWord,
)
from app.providers.stt.audio import NotWav, Piece, Wav, has_speech, plan_pieces, read_wav

PARALLEL = 4
MAX_REPEATED_WORDS = 6


class NoSpeech(ValueError):
    """Nothing was said. The caller shows "We couldn't hear any words" and pays for nothing (STT-04)."""


def _repeated_words(before: str, after: str) -> int:
    """How many words at the start of ``after`` were already said at the end of ``before``."""
    left, right = before.split(), after.split()
    for count in range(min(MAX_REPEATED_WORDS, len(left), len(right)), 0, -1):
        if normalise(" ".join(left[-count:])) == normalise(" ".join(right[:count])):
            return count
    return 0


def join(
    parts: list[tuple[Piece, NormalizedTranscript]], duration_ms: int, language: str | None
) -> NormalizedTranscript:
    """Put pieces together with times that count from the start of the whole recording."""
    segments: list[TranscriptSegment] = []
    words: list[TranscriptWord] = []
    texts: list[str] = []
    for piece, part in parts:
        skip = _repeated_words(texts[-1], part.text) if piece.overlaps and texts else 0
        for word in (part.words or ())[skip:]:
            words.append(
                replace(word, start_ms=word.start_ms + piece.start_ms, end_ms=word.end_ms + piece.start_ms)
            )
        for segment in part.segments:
            tokens = segment.text.split()
            dropped = min(skip, len(tokens))
            skip -= dropped
            if text := " ".join(tokens[dropped:]):
                segments.append(
                    TranscriptSegment(
                        f"s{len(segments) + 1}",
                        segment.start_ms + piece.start_ms,
                        segment.end_ms + piece.start_ms,
                        text,
                        segment.confidence,
                    )
                )
                texts.append(text)
    longest = max(parts, key=lambda row: len(row[1].text))[1]
    known = [part.language_confidence for _, part in parts if part.language_confidence is not None]
    return replace(
        longest,
        text=" ".join(texts),
        language=language or longest.language,
        language_confidence=sum(known) / len(known) if len(known) == len(parts) else None,
        segments=tuple(segments),
        words=tuple(words) if all(part.words is not None for _, part in parts) else None,
        audio_duration_ms=duration_ms,
    )


async def transcribe(provider: STTProvider, request: STTRequest) -> NormalizedTranscript:
    """Transcribe audio of any supported length. Raises NoSpeech instead of returning invented words."""
    try:
        wav: Wav | None = await asyncio.to_thread(read_wav, request.audio)
    except NotWav:
        wav = None
    if wav is None:
        # The length cannot be known without decoding, so the provider's own limit decides.
        result = await provider.transcribe(request)
    else:
        loudness = await asyncio.to_thread(wav.loudness)
        if not has_speech(loudness):
            raise NoSpeech("no speech in the audio")
        limit_ms = provider.capabilities.max_seconds * 1000
        if wav.duration_ms <= limit_ms:
            result = await provider.transcribe(request)
        else:
            result = await _in_pieces(
                provider, request, wav, plan_pieces(loudness, wav.duration_ms, limit_ms)
            )
    if not normalise(result.text):
        raise NoSpeech("the provider heard no words")
    return result


async def _in_pieces(
    provider: STTProvider, request: STTRequest, wav: Wav, pieces: list[Piece]
) -> NormalizedTranscript:
    slots = asyncio.Semaphore(PARALLEL)

    async def one(piece: Piece) -> NormalizedTranscript:
        async with slots:
            audio = await asyncio.to_thread(wav.cut, piece.start_ms, piece.end_ms)
            return await provider.transcribe(replace(request, audio=audio, mime="audio/wav"))

    try:
        async with asyncio.TaskGroup() as group:
            tasks = [group.create_task(one(piece)) for piece in pieces]
    except* ProviderError as errors:
        raise errors.exceptions[0] from None
    return join(
        [(piece, task.result()) for piece, task in zip(pieces, tasks, strict=True)],
        wav.duration_ms,
        request.language,
    )
