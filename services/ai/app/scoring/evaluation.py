"""Levels to scores (SCORE-02 to 06, PRD 9.2). Pure: the same judgement always gives the same numbers."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from app.scoring.levels import Placement, level_score

RELEVANCE_CAP = 35
FLIPPED_LEVEL = 2
LEVEL_NAMES = ((20, "Very weak"), (40, "Weak"), (60, "Adequate"), (80, "Strong"), (96, "Excellent"))
Label = Literal["low_confidence", "edited_transcript", "relevance_capped", "position_changed"]


@dataclass(frozen=True, slots=True)
class Judged:
    """One line of the rubric with what the judge decided. ``level`` is None when it could not be judged."""

    key: str
    weight: int
    skill: str | None
    level: int | None
    placement: Placement = "mid"


@dataclass(frozen=True, slots=True)
class CriterionScore:
    key: str
    weight: int
    skill: str | None
    level: int | None
    placement: Placement | None
    score: int | None
    level_name: str | None


@dataclass(frozen=True, slots=True)
class Scored:
    criteria: tuple[CriterionScore, ...]
    overall: int
    level_name: str
    labels: tuple[Label, ...]
    counts_in_trends: bool


class NotScorable(ValueError):
    """Too much of the judgement is missing for an honest overall score (SCORE-04)."""


def level_name(score: int) -> str:
    """The word for a score between 0 and 96."""
    if score < 0:
        raise ValueError("score must be 0 to 96")
    for top, name in LEVEL_NAMES:
        if score <= top:
            return name
    raise ValueError("score must be 0 to 96")


def _score(item: Judged, *, position_flipped: bool) -> CriterionScore:
    if item.level is None:
        return CriterionScore(item.key, item.weight, item.skill, None, None, None, None)
    level, placement = item.level, item.placement
    if position_flipped and item.skill == "coherence" and level > FLIPPED_LEVEL:
        level, placement = FLIPPED_LEVEL, "high"
    score = level_score(level, placement)
    return CriterionScore(item.key, item.weight, item.skill, level, placement, score, level_name(score))


def score_evaluation(
    judged: Sequence[Judged],
    *,
    position_flipped: bool = False,
    low_confidence: bool = False,
    edited: bool = False,
) -> Scored:
    """Weighted mean of the valid criteria, then the caps. Raises NotScorable instead of guessing."""
    missing = [item for item in judged if item.level is None]
    if len(missing) >= 2 or any(item.skill == "logic" for item in missing):
        raise NotScorable("two or more criteria, or the reasoning, could not be judged")
    criteria = tuple(_score(item, position_flipped=position_flipped) for item in judged)
    valid = [(item.weight, item.score) for item in criteria if item.score is not None]
    weight = sum(share for share, _ in valid)
    if weight <= 0:
        raise NotScorable("no criterion could be judged")
    total = sum(share * score for share, score in valid)
    # Half always rounds up, in whole numbers, so Node gets the same result.
    overall = (2 * total + weight) // (2 * weight)
    labels: list[Label] = []
    if low_confidence:
        labels.append("low_confidence")
    if edited:
        labels.append("edited_transcript")
    if position_flipped:
        labels.append("position_changed")
    off_topic = any(
        item.skill == "relevance" and item.level is not None and item.level <= 1 for item in criteria
    )
    if off_topic and overall > RELEVANCE_CAP:
        overall = RELEVANCE_CAP
        labels.append("relevance_capped")
    return Scored(criteria, overall, level_name(overall), tuple(labels), not (low_confidence or edited))
