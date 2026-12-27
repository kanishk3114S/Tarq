"""Level and placement to points (SCORE-02). Pure, so the same judgement always gives the same number."""

from typing import Literal

Placement = Literal["low", "mid", "high"]

OFFSET: dict[Placement, int] = {"low": 4, "mid": 10, "high": 16}
MAX_LEVEL = 5


def level_score(level: int, placement: Placement) -> int:
    """Convert an anchored level to 0..96. The model never supplies this number (SCORE-01)."""
    if not 0 <= level <= MAX_LEVEL:
        raise ValueError(f"level must be 0 to {MAX_LEVEL}")
    return 0 if level == 0 else (level - 1) * 20 + OFFSET[placement]
