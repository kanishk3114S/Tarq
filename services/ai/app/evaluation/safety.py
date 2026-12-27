"""Stops scoring when somebody may be in danger (PRD 46.4).

These patterns look for a person speaking about themselves, so a debate about suicide policy is not stopped.
They are a first version written by an engineer.
NEEDS REVIEW by a qualified person before real users (PRD 46.4).
"""

import re

_PATTERNS = (
    r"\bi (?:really |just )?(?:want|wanna|plan|am going|'m going) to (?:kill|hurt|harm) myself\b",
    r"\bi (?:want|wanna) to (?:die|end my life)\b",
    r"\bi(?:'m| am) (?:thinking about|thinking of|planning) (?:suicide|killing myself|ending my life)\b",
    r"\bi (?:do not|don't) want to (?:live|be alive) (?:any ?more|anymore)\b",
    r"\b(?:main|mai|mein|mujhe)\b[^.!?]{0,30}\b(?:marna chaht[aei]|mar jaana chaht[aei]|suicide kar)",
    r"\b(?:main|mai|mein)\b[^.!?]{0,30}\bjeena nahi[n]? chaht[aei]",
    r"मैं[^।.!?]{0,30}(?:मरना चाहत|आत्महत्या कर|जीना नहीं चाहत)",
    r"मुझे[^।.!?]{0,30}(?:मरना है|जीना नहीं है)",
)
_DANGER = re.compile("|".join(_PATTERNS), re.IGNORECASE)


def needs_help(text: str) -> bool:
    """True if the person may be talking about harming themselves. The debate must stop, without a score."""
    return bool(_DANGER.search(text.replace("\u2019", "'")))
