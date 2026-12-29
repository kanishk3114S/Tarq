"""Numbered segments, word counts and the decision whether a debate can be judged at all (PRD 12.1, 43.1)."""

import re
from dataclasses import dataclass
from typing import Any, Literal

from app.core.text import word_error_rate, words
from app.evaluation.safety import needs_help

MAX_SEGMENT_WORDS = 40
MIN_GROUP_TURNS = 2
MIN_STT_CONFIDENCE = 0.6
LANGUAGES = ("en", "hi", "hi-Latn")
_SENTENCE = re.compile(r"[^.!?\u0964\n]+[.!?\u0964]*[\"'\u201d\u2019)]*")

Reason = Literal["too_short", "too_few_turns", "unsupported_language", "check_transcript", "safety_stop"]


@dataclass(frozen=True, slots=True)
class Segment:
    """One numbered piece of speech, for example ``U3.2``. Times are None for typed text."""

    id: str
    turn_id: str
    is_user: bool
    text: str
    start_ms: int | None = None
    end_ms: int | None = None


@dataclass(frozen=True, slots=True)
class Prepared:
    segments: tuple[Segment, ...]
    user_words: int
    edited_ratio: float

    @property
    def by_id(self) -> dict[str, Segment]:
        return {segment.id: segment for segment in self.segments}


def _sentences(text: str) -> list[str]:
    """Sentences, with run-on speech cut into pieces small enough to point at."""
    pieces: list[str] = []
    for match in _SENTENCE.finditer(text):
        tokens = match.group().split()
        for start in range(0, len(tokens), MAX_SEGMENT_WORDS):
            piece = " ".join(tokens[start : start + MAX_SEGMENT_WORDS])
            if words(piece):
                pieces.append(piece)
    return pieces


def prepare(turns: list[dict[str, Any]]) -> Prepared:
    """Number everything that was said. The judge can only quote by these numbers."""
    segments: list[Segment] = []
    original: list[str] = []
    final: list[str] = []
    for turn in turns:
        is_user = turn["participant"] == "user"
        timed = turn.get("segments") or []
        rows = (
            [(item["text"], item["start_ms"], item["end_ms"]) for item in timed if words(item["text"])]
            if timed
            else [(text, None, None) for text in _sentences(turn["text"])]
        )
        segments += [
            Segment(f"{turn['id']}.{number}", turn["id"], is_user, text, start, end)
            for number, (text, start, end) in enumerate(rows, start=1)
        ]
        if is_user:
            final.append(turn["text"])
            original.append(turn.get("original_text") or turn["text"])
    ratio = min(1.0, word_error_rate(" ".join(original), " ".join(final)))
    return Prepared(tuple(segments), sum(len(words(text)) for text in final), round(ratio, 4))


def not_eligible(request: dict[str, Any], prepared: Prepared, *, min_words: int) -> Reason | None:
    """Why no score may be given, or None. Checked before any model is paid."""
    said = [segment.text for segment in prepared.segments if segment.is_user]
    if needs_help(" ".join(said)):
        return "safety_stop"
    if request["language"] not in LANGUAGES:
        return "unsupported_language"
    confidence = request.get("stt_confidence")
    if confidence is not None and confidence < MIN_STT_CONFIDENCE:
        return "check_transcript"
    # Somebody who spoke once in a discussion is told to speak more often, not to speak longer.
    turns = {segment.turn_id for segment in prepared.segments if segment.is_user}
    if request["mode"] == "group" and len(turns) < MIN_GROUP_TURNS:
        return "too_few_turns"
    if prepared.user_words < min_words:
        return "too_short"
    return None
