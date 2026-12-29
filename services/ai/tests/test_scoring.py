"""Scores from levels (SCORE-02 to 06, PRD 9.2). This folder must keep 100% branch coverage."""

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.core.product_config import load_rubrics
from app.scoring.evaluation import Judged, NotScorable, level_name, score_evaluation

SOLO = load_rubrics()["modes"]["solo"]
PRD_A2 = {
    "logic": (3, "mid"),
    "critical_thinking": (2, "high"),
    "clarity": (4, "low"),
    "evidence": (2, "high"),
    "counterargument": (1, "mid"),
    "coherence": (3, "high"),
    "relevance": (4, "high"),
    "conclusion": (2, "mid"),
}


def judged(**changes):
    levels = {**PRD_A2, **changes}
    return [
        Judged(item["key"], item["weight"], item["skill"], *(levels[item["key"]] or (None, "mid")))
        for item in SOLO
    ]


def test_the_worked_example_in_the_prd():
    result = score_evaluation(judged())
    assert (result.overall, result.level_name, result.labels) == (43, "Adequate", ())
    assert result.counts_in_trends
    assert [item.score for item in result.criteria] == [50, 36, 64, 36, 10, 56, 76, 30]


@pytest.mark.parametrize(
    ("score", "name"),
    [
        (0, "Very weak"),
        (20, "Very weak"),
        (21, "Weak"),
        (41, "Adequate"),
        (61, "Strong"),
        (81, "Excellent"),
        (96, "Excellent"),
    ],
)
def test_level_names_change_at_their_borders(score, name):
    assert level_name(score) == name


@pytest.mark.parametrize("score", [-1, 97])
def test_a_score_outside_the_scale_is_a_bug(score):
    with pytest.raises(ValueError, match="0 to 96"):
        level_name(score)


def test_one_missing_criterion_leaves_both_sums():
    result = score_evaluation(judged(conclusion=None))
    assert result.overall == round((4280 - 150) / 95)
    assert result.criteria[-1].score is None
    assert result.criteria[-1].level_name is None


@pytest.mark.parametrize("missing", [{"logic": None}, {"clarity": None, "evidence": None}])
def test_too_much_missing_gives_no_score(missing):
    with pytest.raises(NotScorable):
        score_evaluation(judged(**missing))


def test_a_rubric_without_weight_gives_no_score():
    with pytest.raises(NotScorable):
        score_evaluation([Judged("x", 0, None, 3)])


def test_off_topic_is_capped_and_says_so():
    strong = {item["key"]: (5, "high") for item in SOLO}
    result = score_evaluation(judged(**{**strong, "relevance": (1, "high")}))
    assert (result.overall, result.level_name) == (35, "Weak")
    assert result.labels == ("relevance_capped",)


def test_off_topic_and_already_low_is_not_labelled_as_capped():
    weak = {item["key"]: (1, "low") for item in SOLO}
    assert score_evaluation(judged(**weak)).labels == ()


def test_changing_sides_caps_coherence_only():
    result = score_evaluation(judged(coherence=(5, "low")), position_flipped=True)
    coherence = next(item for item in result.criteria if item.key == "coherence")
    assert (coherence.level, coherence.score) == (2, 36)
    assert result.labels == ("position_changed",)
    low = score_evaluation(judged(coherence=(1, "low")), position_flipped=True)
    assert next(item for item in low.criteria if item.key == "coherence").score == 4


def test_short_and_edited_debates_stay_out_of_trends():
    short = score_evaluation(judged(), low_confidence=True)
    edited = score_evaluation(judged(), edited=True)
    assert (short.labels, short.counts_in_trends) == (("low_confidence",), False)
    assert (edited.labels, edited.counts_in_trends) == (("edited_transcript",), False)
    assert short.overall == edited.overall == 43


LEVEL = st.tuples(st.integers(0, 5), st.sampled_from(["low", "mid", "high"]))


@given(
    st.fixed_dictionaries({item["key"]: LEVEL for item in SOLO}),
    st.sampled_from([item["key"] for item in SOLO]),
)
def test_same_input_same_score_and_a_better_level_never_costs_points(levels, key):
    before = score_evaluation(judged(**levels))
    assert before == score_evaluation(judged(**levels))
    assert 0 <= before.overall <= 96
    better = {**levels, key: (min(5, levels[key][0] + 1), levels[key][1])}
    assert score_evaluation(judged(**better)).overall >= before.overall


def test_nothing_that_scores_knows_how_somebody_speaks() -> None:
    """SPEECH-02, followed through every import and not only the first."""
    import ast
    from pathlib import Path

    root = Path(__file__).parents[1] / "app"
    waiting = [path for part in ("evaluation", "scoring") for path in (root / part).rglob("*.py")]
    assert waiting
    seen: set[Path] = set()
    while waiting:
        path = waiting.pop()
        if path in seen:
            continue
        seen.add(path)
        for node in ast.walk(ast.parse(path.read_text("utf-8"))):
            names = [node.module or ""] if isinstance(node, ast.ImportFrom) else []
            if isinstance(node, ast.ImportFrom):
                names += [f"{node.module}.{alias.name}" for alias in node.names]
            if isinstance(node, ast.Import):
                names += [alias.name for alias in node.names]
            for name in names:
                assert "speech" not in name.split("."), f"{path.name} imports {name}"
                file = root.parent / Path(*name.split("."))
                for found in (file.with_suffix(".py"), file / "__init__.py"):
                    if name.startswith("app") and found.is_file():
                        waiting.append(found)
