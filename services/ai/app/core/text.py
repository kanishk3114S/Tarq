"""Text helpers shared by the quote check, the edit ratio and the speech comparison. Pure functions."""

import re
import unicodedata
from collections.abc import Sequence
from difflib import SequenceMatcher

_QUOTES = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2026": "..."})
_LATIN = re.compile(r"[A-Za-z]")
_DEVANAGARI = re.compile(r"[\u0904-\u0939\u0958-\u0961]")


def words(text: str) -> list[str]:
    """Split on spaces and keep what contains a letter or a digit, in any script."""
    return [token for token in text.split() if any(char.isalnum() for char in token)]


def normalise(text: str) -> str:
    """Lowercase, one form of Unicode, no punctuation, single spaces (EVAL-03)."""
    folded = unicodedata.normalize("NFKC", text.translate(_QUOTES)).casefold()
    # Marks carry the vowels in Devanagari, so they stay. Everything else that is not a letter or digit goes.
    kept = (char if char.isalnum() or unicodedata.category(char).startswith("M") else " " for char in folded)
    return " ".join("".join(kept).replace("\u200d", "").replace("\u200c", "").split())


def estimate_tokens(text: str) -> int:
    """Rather too many than too few: a request over a provider's limit is refused as a whole (CTX-03)."""
    plain = sum(character.isascii() for character in text)
    return plain // 3 + (len(text) - plain) + 1


def distance(reference: Sequence[str], other: Sequence[str]) -> int:
    """Fewest insertions, deletions and replacements that turn one sequence into the other."""
    previous = list(range(len(other) + 1))
    for row, left in enumerate(reference, start=1):
        current = [row]
        for column, right in enumerate(other, start=1):
            change = previous[column - 1] + (left != right)
            current.append(min(change, previous[column] + 1, current[-1] + 1))
        previous = current
    return previous[-1]


def word_error_rate(reference: str, other: str) -> float:
    """Changed words as a share of the reference. Case and punctuation do not count."""
    left, right = normalise(reference).split(), normalise(other).split()
    if not left:
        return 0.0 if not right else 1.0
    return distance(left, right) / len(left)


def character_error_rate(reference: str, other: str) -> float:
    left, right = normalise(reference).replace(" ", ""), normalise(other).replace(" ", "")
    if not left:
        return 0.0 if not right else 1.0
    return distance(left, right) / len(left)


def find_quote(quote: str, source: str, *, minimum: float = 0.92) -> str | None:
    """Return the words of ``source`` that ``quote`` repeats, as they stand there, or None (EVAL-03)."""
    wanted = normalise(quote).split()
    # One spoken token can normalise to several words ("well-known") or to none ("-").
    tokens = [(match.start(), match.end(), normalise(match.group())) for match in re.finditer(r"\S+", source)]
    tokens = [token for token in tokens if token[2]]
    if not wanted or not tokens:
        return None
    target = " ".join(wanted)
    best: tuple[float, int, int] | None = None
    for start in range(len(tokens)):
        joined = ""
        for end in range(start, len(tokens)):
            joined = f"{joined} {tokens[end][2]}".strip()
            if joined == target:
                return source[tokens[start][0] : tokens[end][1]]
            if len(joined) > len(target) * 1.1:
                break
            if len(joined) >= len(target) * 0.9:
                likeness = SequenceMatcher(None, target, joined, autojunk=False).ratio()
                if likeness >= minimum and (best is None or likeness > best[0]):
                    best = (likeness, start, end)
    return None if best is None else source[tokens[best[1]][0] : tokens[best[2]][1]]


def script_of(text: str) -> str:
    """``devanagari`` or ``latin``, whichever most letters belong to. ``none`` without letters."""
    devanagari, latin = len(_DEVANAGARI.findall(text)), len(_LATIN.findall(text))
    if not devanagari and not latin:
        return "none"
    return "devanagari" if devanagari >= latin else "latin"
