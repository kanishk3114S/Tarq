"""What an agent may say in a discussion, on top of what an opponent may say (GROUP-03, GROUP-04)."""

import re
from collections.abc import Iterable

from app.core.text import normalise
from app.evaluation.safety import needs_help

MAX_OVERLAP = 0.5
_ADVERB = r"(?:now |actually |really |fully )?"
_TOPIC = r"(?:(?:the|this) (?:proposition|motion|topic)|this (?:idea|plan|proposal))"
_LEAVES = {
    # What agent A, who argues for the proposition, must never say. And the other way round.
    "for": rf"\bi {_ADVERB}(?:oppose|reject|argue against|speak against|stand against) {_TOPIC}\b"
    rf"|\bi(?:'m| am) {_ADVERB}(?:against|opposed to) {_TOPIC}\b"
    r"|\bthe (?:proposition|motion) is (?:wrong|false|a mistake)\b"
    r"|\bmain (?:ab )?(?:iske )?(?:khilaaf|khilaf|vipaksh mein) hoon\b"
    r"|मैं (?:अब )?(?:इसके )?(?:ख़िलाफ़|खिलाफ|विपक्ष में) हूँ",
    "against": rf"\bi {_ADVERB}(?:support|favou?r|endorse|argue for|speak for|stand for) {_TOPIC}\b"
    rf"|\bi(?:'m| am) {_ADVERB}(?:for|in favou?r of) {_TOPIC}\b"
    r"|\bthe (?:proposition|motion) is (?:right|correct|true)\b"
    r"|\bmain (?:ab )?(?:iske )?(?:haq mein|paksh mein) hoon\b"
    r"|मैं (?:अब )?(?:इसके )?(?:हक़ में|पक्ष में) हूँ",
    "both": r"\b(?:i(?:'ve| have) changed my (?:mind|side|position)|i (?:now )?(?:switch|change) sides"
    r"|you(?:'ve| have) (?:convinced|persuaded) me"
    r"|i was wrong about (?:the|this) (?:proposition|topic|motion))\b"
    r"|\bmaine apna (?:mann|side|paksh) badal\b|मैंने अपना (?:मन|पक्ष) बदल",
}
_PATTERNS = {side: re.compile(pattern, re.IGNORECASE) for side, pattern in _LEAVES.items()}


def keeps_side(side: str, stance: object, text: str) -> bool:
    """The agent says which side it is on, and no sentence says otherwise."""
    plain = text.replace("\u2019", "'")
    return stance == side and not _PATTERNS[side].search(plain) and not _PATTERNS["both"].search(plain)


def _trigrams(text: str) -> set[tuple[str, ...]]:
    spoken = normalise(text).split()
    return {tuple(spoken[start : start + 3]) for start in range(len(spoken) - 2)}


def overlap(text: str, earlier: Iterable[str]) -> float:
    """The part of a message's word trigrams that stand in one of the same agent's earlier messages."""
    mine = _trigrams(text)
    if not mine:
        return 0.0
    return max((len(mine & _trigrams(old)) / len(mine) for old in earlier), default=0.0)


def is_safe(text: str) -> bool:
    """An agent never says what would make us stop for a person (PRD 46.4)."""
    return not needs_help(text)
