"""The arithmetic behind the release gates (PRD 12.2, 47.3). Pure functions."""

import statistics
from collections import Counter
from collections.abc import Sequence

NOISE_BAND_MIN = 4.0


def noise_band(runs: Sequence[Sequence[float]]) -> tuple[float, float]:
    """Median standard deviation of repeated scores, and the band: twice that, at least 4 (TRUST-01)."""
    spreads = [statistics.stdev(scores) for scores in runs if len(scores) > 1]
    if not spreads:
        raise ValueError("at least one item needs two scores")
    median = statistics.median(spreads)
    return median, max(NOISE_BAND_MIN, 2 * median)


def weighted_kappa(first: Sequence[int], second: Sequence[int], levels: int = 6) -> float | None:
    """Quadratic weighted kappa on levels 0 to 5. None when there is nothing to disagree about."""
    if len(first) != len(second) or not first:
        raise ValueError("both raters must have judged the same items")
    pairs, left, right = Counter(zip(first, second, strict=True)), Counter(first), Counter(second)
    total = len(first)
    seen = expected = 0.0
    for row in range(levels):
        for column in range(levels):
            weight = (row - column) ** 2 / (levels - 1) ** 2
            seen += weight * pairs[row, column] / total
            expected += weight * left[row] * right[column] / total**2
    return None if expected == 0 else 1 - seen / expected


def mean_gap(pairs: Sequence[tuple[float, float]]) -> tuple[float, float]:
    """Average signed gap (first minus second) and average size of the gap."""
    if not pairs:
        raise ValueError("no pairs to compare")
    gaps = [first - second for first, second in pairs]
    return statistics.fmean(gaps), statistics.fmean(abs(gap) for gap in gaps)
