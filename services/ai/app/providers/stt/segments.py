"""Groups timed words into sentences, for providers that return words only."""

from collections.abc import Sequence

from app.providers.base import TranscriptSegment, TranscriptWord

ENDS = (".", "?", "!", "\u0964")
MAX_WORDS = 40


def segments_from_words(words: Sequence[TranscriptWord]) -> tuple[TranscriptSegment, ...]:
    """A segment ends at the end of a sentence, or after 40 words when speech runs on."""
    segments: list[TranscriptSegment] = []
    current: list[TranscriptWord] = []
    for index, word in enumerate(words):
        current.append(word)
        if word.text.endswith(ENDS) or len(current) == MAX_WORDS or index == len(words) - 1:
            text = " ".join(item.text for item in current)
            segments.append(
                TranscriptSegment(f"s{len(segments) + 1}", current[0].start_ms, current[-1].end_ms, text)
            )
            current = []
    return tuple(segments)
