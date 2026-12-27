import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.core.circuit_breaker import CircuitBreaker
from app.scoring.levels import Placement, level_score


@pytest.mark.parametrize(
    ("level", "scores"),
    [
        (0, (0, 0, 0)),
        (1, (4, 10, 16)),
        (2, (24, 30, 36)),
        (3, (44, 50, 56)),
        (4, (64, 70, 76)),
        (5, (84, 90, 96)),
    ],
)
def test_levels_match_the_prd_table(level: int, scores: tuple[int, int, int]) -> None:
    placements: tuple[Placement, ...] = ("low", "mid", "high")
    assert tuple(level_score(level, placement) for placement in placements) == scores


@pytest.mark.parametrize("level", [-1, 6])
def test_impossible_levels_are_refused(level: int) -> None:
    with pytest.raises(ValueError, match="level"):
        level_score(level, "mid")


class Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def test_breaker_needs_twenty_calls_before_it_opens() -> None:
    breaker = CircuitBreaker(now=Clock())
    for _ in range(19):
        breaker.record(succeeded=False)
    assert breaker.state == "closed"
    breaker.record(succeeded=False)
    assert breaker.state == "open"
    assert not breaker.try_acquire()


def test_breaker_half_opens_for_one_probe() -> None:
    clock = Clock()
    breaker = CircuitBreaker(now=clock)
    for index in range(20):
        breaker.record(succeeded=index % 2 == 0)
    assert breaker.state == "open"
    clock.now = 30
    assert breaker.try_acquire()
    assert not breaker.try_acquire()
    breaker.record(succeeded=False)
    assert breaker.state == "open"
    clock.now = 60
    assert breaker.try_acquire()
    breaker.record(succeeded=True)
    assert breaker.state == "closed"


def test_old_calls_leave_the_window() -> None:
    clock = Clock()
    breaker = CircuitBreaker(now=clock)
    for _ in range(19):
        breaker.record(succeeded=False)
    clock.now = 61
    breaker.record(succeeded=False)
    assert breaker.state == "closed"


@given(st.lists(st.booleans(), max_size=19))
def test_breaker_never_opens_below_the_minimum(results: list[bool]) -> None:
    breaker = CircuitBreaker(now=Clock())
    for ok in results:
        breaker.record(succeeded=ok)
    assert breaker.state == "closed"
