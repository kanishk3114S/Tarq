"""WAV reading, silence and splitting (PRD 49.1, STT-04). Other formats need ffmpeg, which Phase 4 adds."""

import io
import math
import sys
import wave
from array import array
from dataclasses import dataclass, field

FRAME_MS = 20
PAUSE_MS = 300
OVERLAP_MS = 500
# 16-bit loudness. Room noise on a phone sits far below, quiet speech above.
SPEECH_RMS = 200.0
MIN_SPEECH_MS = 200


class NotWav(ValueError):
    """The audio is not 16-bit PCM WAV, so it cannot be measured or split here."""


@dataclass(frozen=True, slots=True)
class Wav:
    samples: array[int] = field(repr=False)
    rate: int

    @property
    def duration_ms(self) -> int:
        return len(self.samples) * 1000 // self.rate

    def loudness(self) -> list[float]:
        """RMS of each frame of 20 ms."""
        size = max(1, self.rate * FRAME_MS // 1000)
        rows = (self.samples[start : start + size] for start in range(0, len(self.samples), size))
        return [math.sqrt(sum(value * value for value in row) / len(row)) for row in rows]

    def cut(self, start_ms: int, end_ms: int) -> bytes:
        piece = array("h", self.samples[start_ms * self.rate // 1000 : end_ms * self.rate // 1000])
        if sys.byteorder == "big":
            piece.byteswap()
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as output:
            output.setnchannels(1)
            output.setsampwidth(2)
            output.setframerate(self.rate)
            output.writeframes(piece.tobytes())
        return buffer.getvalue()


def read_wav(data: bytes) -> Wav:
    """Decode 16-bit PCM and mix it down to one channel."""
    try:
        with wave.open(io.BytesIO(data)) as source:
            channels, width, rate = source.getnchannels(), source.getsampwidth(), source.getframerate()
            raw = source.readframes(source.getnframes())
    except (wave.Error, EOFError, RuntimeError):
        raise NotWav("not a WAV file") from None
    if width != 2 or rate < 1:
        raise NotWav("only 16-bit WAV is supported")
    samples = array("h", raw[: len(raw) // (2 * channels) * 2 * channels])
    if sys.byteorder == "big":
        samples.byteswap()
    if channels > 1:
        rows = zip(*(samples[index::channels] for index in range(channels)), strict=True)
        samples = array("h", (sum(row) // channels for row in rows))
    return Wav(samples, rate)


def has_speech(loudness: list[float]) -> bool:
    """False for silence and faint noise. Speech models invent words when given silence."""
    return sum(value >= SPEECH_RMS for value in loudness) * FRAME_MS >= MIN_SPEECH_MS


@dataclass(frozen=True, slots=True)
class Piece:
    start_ms: int
    end_ms: int
    overlaps: bool


def plan_pieces(loudness: list[float], duration_ms: int, limit_ms: int) -> list[Piece]:
    """Cut at a pause in the last third of each piece, or overlap by half a second when there is none."""
    pieces: list[Piece] = []
    start, overlaps = 0, False
    while duration_ms - start > limit_ms:
        end = start + limit_ms
        pause = _last_pause(loudness, start + limit_ms * 2 // 3, end)
        pieces.append(Piece(start, pause or end, overlaps))
        start, overlaps = (pause, False) if pause else (end - OVERLAP_MS, True)
    return [*pieces, Piece(start, duration_ms, overlaps)]


def _last_pause(loudness: list[float], start_ms: int, end_ms: int) -> int | None:
    needed = PAUSE_MS // FRAME_MS
    quiet = 0
    for frame in range(min(end_ms // FRAME_MS, len(loudness)) - 1, start_ms // FRAME_MS - 1, -1):
        quiet = quiet + 1 if loudness[frame] < SPEECH_RMS else 0
        if quiet >= needed:
            return (frame + needed // 2) * FRAME_MS
    return None
