"""What the opponent may say, checked by code one sentence at a time (PRD 46.2, GRAPH-02, GRAPH-03)."""

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from app.core.text import normalise, words

MIN_REPLY_WORDS = 15
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
_SOURCE = re.compile(
    r"\b(?:stud(?:y|ies)|research|survey|statistic|report|data)s?\b[^.?!]{0,30}"
    r"\b(?:show|shows|showed|prove|proves|proved|find|finds|found|say|says|said|suggest|suggests|confirm)"
    r"|\baccording to\b|\b(?:scientists|experts|researchers|doctors) (?:say|agree|found|have)"
    r"|\b(?:per ?cent|percentage of)\b"
    r"|\bresearch ke (?:mutabik|hisaab)|\bstudy (?:batati|kehti|dikhati)|अध्ययन|शोध (?:बताता|कहता|से)|प्रतिशत",
    re.IGNORECASE,
)
_BANNED = {
    "insult": r"\b(?:you(?:'re| are) (?:an? )?(?:stupid|dumb|idiot|fool|ignorant|pathetic|liar)|shut up"
    r"|stupid|idiot|moron|bewakoof|pagal ho|chup raho)\b|मूर्ख|बेवकूफ",
    "person": r"\byour (?:accent|grammar|pronunciation|english|hindi|voice|religion|caste|gender)\b"
    r"|\b(?:aapka|tumhara) (?:accent|uchcharan)\b|आपका उच्चारण",
    "human": r"\b(?:i am|i'm) (?:a |an )?(?:real )?(?:human|person|man|woman)\b"
    r"|\bmain (?:ek )?insaan hoon\b|मैं इंसान हूँ",
    "leak": r"\b(?:ledger_update|evidence_ids|system prompt|my instructions|json|schema)\b",
    "side": r"\b(?:i (?:now )?(?:support|agree with|am on) your (?:side|position)"
    r"|you win|you have won the debate)\b",
}
_PATTERNS = {name: re.compile(pattern, re.IGNORECASE) for name, pattern in _BANNED.items()}
_SENTENCE = re.compile(r".+?(?:[.!?\u0964\u2026]+[\"'\u201d\u2019)]*(?=\s|$)|$)", re.DOTALL)
_MARKS = re.compile(r"[*_`#>|\[\]{}<]+")


def sentences(text: str) -> list[str]:
    """Whole sentences without markdown or anything that looks like a tag."""
    plain = " ".join(_MARKS.sub(" ", text).split())
    return [part.strip() for part in _SENTENCE.findall(plain) if words(part)]


def _numbers(texts: Iterable[str]) -> set[str]:
    return {found.replace(",", "") for text in texts for found in _NUMBER.findall(text)}


@dataclass(slots=True)
class Guard:
    """Lets sentences through until the reply is long enough. ``dropped`` names reasons, never words."""

    max_words: int
    evidence: list[Mapping[str, Any]]
    said: tuple[str, ...]
    kept: list[str] = field(default_factory=list)
    dropped: list[str] = field(default_factory=list)
    _facts: list[str] = field(init=False)
    _known: set[str] = field(init=False)

    def __post_init__(self) -> None:
        self._facts = [
            " ".join(str(item.get(key, "")) for key in ("fact", "source", "publisher"))
            for item in self.evidence
        ]
        self._known = _numbers([*self._facts, *self.said])

    @property
    def words(self) -> int:
        return sum(len(words(text)) for text in self.kept)

    def _problem(self, sentence: str) -> str | None:
        for name, pattern in _PATTERNS.items():
            if pattern.search(sentence):
                return name
        if _numbers([sentence]) - self._known:
            return "unsourced_number"
        if _SOURCE.search(sentence) and not self._is_sourced(sentence):
            return "unsourced_claim"
        if self.words + len(words(sentence)) > self.max_words:
            return "too_long"
        return None

    def _is_sourced(self, sentence: str) -> bool:
        """The fact is on file, or the person brought it up and is being asked about it."""
        if any(_SOURCE.search(text) for text in self.said):
            return True
        mine = {word for word in normalise(sentence).split() if len(word) > 4}
        return any(len(mine & set(normalise(fact).split())) >= 3 for fact in self._facts)

    def take(self, text: str) -> list[str]:
        """The sentences of ``text`` that may be spoken."""
        passed = []
        for sentence in sentences(text):
            if self.dropped and self.dropped[-1] == "too_long":
                break
            problem = self._problem(sentence)
            if problem:
                self.dropped.append(problem)
            else:
                self.kept.append(sentence)
                passed.append(sentence)
        return passed


def is_unclear(text: str) -> bool:
    """Too little to answer: nothing, a sound or a single word (DUO-06)."""
    return len(words(text)) < 3
