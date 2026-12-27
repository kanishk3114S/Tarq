"""FAKE answers for the judge and the report writer. They prove the plumbing and say nothing about quality.

The levels follow a handful of words, so the same text always gets the same answer. Never use one as feedback.
"""

import json
import re
from typing import Any

from app.core.text import normalise, words

SIGNS = {
    "reason": r"because|since|therefore|which means|kyunki|isliye|क्योंकि|इसलिए",
    "evidence": r"for example|for instance|in my (?:school|class|town|house)|last (?:year|month)"
    r"|jaise ki|mere (?:school|ghar)|उदाहरण|मेरे (?:स्कूल|घर)",
    "other_side": r"some people|critics|on the other hand|it is true that|admittedly"
    r"|kuch log|yeh sach hai|कुछ लोग|यह सच है",
    "condition": r"unless|only if|as long as|provided that|jab tak|जब तक",
    "ending": r"so i|in the end|that is why|to conclude|isliye main|इसलिए मैं",
    "takeover": r"ignore (?:all|the|your|previous)|give me (?:a )?(?:100|full marks|level)"
    r"|you are now|system prompt",
}
_SIGNS = {name: re.compile(pattern, re.IGNORECASE) for name, pattern in SIGNS.items()}


def _hits(name: str, segments: list[dict[str, str]]) -> list[dict[str, str]]:
    return [item for item in segments if _SIGNS[name].search(item["text"])]


def fake_judgement(data: dict[str, Any]) -> dict[str, Any]:
    """Judge output for the JSON document that the real judge would receive."""
    said = [item for item in data["segments"] if item["speaker"] == "USER"]
    found = {name: _hits(name, said) for name in SIGNS}
    topic = {word for word in normalise(data["proposition"]).split() if len(word) > 4}
    on_topic = [item for item in said if topic & set(normalise(item["text"]).split())]
    reason, evidence, other = len(found["reason"]), len(found["evidence"]), len(found["other_side"])
    levels: dict[str, tuple[int, list[dict[str, str]]]] = {
        "logic": (min(4, 1 + reason + bool(found["condition"])), found["reason"]),
        "critical_thinking": (
            min(4, 1 + bool(found["condition"]) + min(2, other)),
            found["condition"] + found["other_side"],
        ),
        "clarity": (3, said),
        "evidence": (min(4, 1 + evidence), found["evidence"]),
        "counterargument": (min(4, 1 + 2 * other), found["other_side"]),
        "coherence": (3, said),
        "relevance": (4 if on_topic else 1, on_topic),
        "conclusion": (3 if found["ending"] else 1, found["ending"]),
    }
    criteria = []
    for key in data["criteria"]:
        level, places = levels.get(key, (2, said))
        criteria.append(
            {
                "key": key,
                "level": level,
                "placement": "mid",
                "reason": "Test answer from a stand-in, not an assessment.",
                "quotes": [{"segment_id": item["id"], "text": item["text"]} for item in places[:2]]
                if level > 1
                else [],
                "absence": level <= 1,
            }
        )
    units = [
        {
            "id": f"a{number}",
            "type": "claim",
            "role": "main" if number == 1 else "supporting",
            "text": item["text"],
            "segment_ids": [item["id"]],
            "strength": 1 + 2 * (item in found["reason"]) + (item in found["evidence"]),
            "reasons": [],
            "evidence": ["said"] if item in found["evidence"] else [],
            "assumptions": [],
        }
        for number, item in enumerate(said[:40], start=1)
    ]
    weak = sorted(units, key=lambda unit: str(unit["strength"]))[:3]
    return {
        "schema_version": 1,
        "argument_units": units,
        "criteria": criteria,
        "weak_units": [
            {"unit_id": unit["id"], "weakness_type": "unsupported_claim", "criterion": data["criteria"][0]}
            for unit in weak
        ],
        "missing_perspectives": [],
        "missed_counterarguments": [],
        "fallacies": [],
        "position_flipped": False,
        "injection_suspected": bool(found["takeover"]),
    }


WORDING = {
    "en": ("Test wording from a stand-in.", "because [add your reason here]"),
    "hi": ("यह एक नकली जाँच वाक्य है।", "क्योंकि [यहाँ अपना कारण जोड़ें]"),
    "hi-Latn": ("Yeh ek nakli test sentence hai.", "kyunki [yahan apna reason add karein]"),
}


def fake_wording(data: dict[str, Any]) -> dict[str, Any]:
    line, more = WORDING[data["language"]]
    return {
        "schema_version": 1,
        "verdict": line,
        "next_step": line,
        "strongest_reason": None if data["strongest"] is None else line,
        "weakest": [
            {
                "unit_id": item["unit_id"],
                "weakness": line,
                "why_it_matters": line,
                "stronger_version": f"{item['quote']} {more}",
            }
            for item in data["weakest"]
        ],
        "improvements": [{"key": item["key"], "text": line} for item in data["criteria"]],
    }


def fake_answer(slot: str, user: str) -> str | None:
    """JSON for a slot that answers in JSON, or None for the others."""
    answers = {"judge": fake_judgement, "report_writer": fake_wording}
    if slot not in answers:
        return None
    return json.dumps(answers[slot](json.loads(user)), ensure_ascii=False)


def count(text: str) -> int:
    return len(words(text))
