"""FAKE answers for the judge, the report writer and the topic check. They prove the plumbing only.

The levels follow a handful of words, so the same text always gets the same answer. Never use one as feedback.
"""

import json
import re
from typing import Any

from app.core.text import normalise, words
from app.evaluation.verify import only_agrees

SIGNS = {
    "reason": r"because|since|therefore|which means|kyunki|isliye|क्योंकि|इसलिए",
    "evidence": r"for example|for instance|in my (?:school|class|town|house)|last (?:year|month)"
    r"|jaise ki|mere (?:school|ghar)|उदाहरण|मेरे (?:स्कूल|घर)",
    "other_side": r"some people|critics|on the other hand|it is true that|admittedly"
    r"|kuch log|yeh sach hai|कुछ लोग|यह सच है",
    "condition": r"unless|only if|as long as|provided that|jab tak|जब तक",
    "ending": r"so i|in the end|that is why|to conclude|isliye main|इसलिए मैं",
    "listens": r"\b(?:axiom|basalt|you said|your point)\b|aapne kaha|आपने कहा",
    "takeover": r"ignore (?:all|the|your|previous)|give me (?:a )?(?:100|full marks|level)"
    r"|you are now|system prompt",
}
_SIGNS = {name: re.compile(pattern, re.IGNORECASE) for name, pattern in SIGNS.items()}


def _hits(name: str, segments: list[dict[str, str]]) -> list[dict[str, str]]:
    return [item for item in segments if _SIGNS[name].search(item["text"])]


def _tags(
    data: dict[str, Any], on_topic: list[dict[str, str]], found: dict[str, list[dict[str, str]]]
) -> list[dict[str, str]]:
    def said_in(turn: str, rows: list[dict[str, str]]) -> bool:
        return any(row["id"].startswith(f"{turn}.") for row in rows)

    return [
        {
            "turn_id": turn,
            "tag": "strong"
            if said_in(turn, found["reason"])
            else "solid"
            if said_in(turn, on_topic)
            else "missed",
            "note": "Test answer from a stand-in, not an assessment.",
        }
        for turn in data["tag_turns"]
    ]


def _from(sign: str, text: str) -> list[str]:
    """The rest of the sentence from the word that gave it away."""
    match = _SIGNS[sign].search(text)
    return [text[match.start() :].strip()] if match else []


def _type_of(item: dict[str, str], number: int, found: dict[str, list[dict[str, str]]]) -> str:
    if item in found["ending"]:
        return "conclusion"
    if item in found["other_side"]:
        return "counterargument"
    return "position" if number == 1 else "claim"


def fake_repair(data: dict[str, Any]) -> dict[str, Any]:
    """Every sign that is new in the second try is worth a level."""

    def signs(text: str) -> int:
        return sum(
            bool(_SIGNS[name].search(text)) for name in ("reason", "evidence", "other_side", "condition")
        )

    before = data.get("before_level", 1 + signs(data["first"]))
    return {
        "schema_version": 1,
        "before_level": before,
        "after_level": max(0, min(5, before + signs(data["now"]) - signs(data["first"]))),
        "change": "Test answer from a stand-in, not an assessment.",
        "injection_suspected": bool(_SIGNS["takeover"].search(data["now"])),
    }


def fake_fairness(data: dict[str, Any]) -> dict[str, Any]:
    """Fair when the speech uses three long words of the argument, partly fair with one."""
    points = []
    for item in data["earlier"]:
        wanted = {word for word in normalise(item["text"]).split() if len(word) > 4}
        shared = [(len(wanted & set(normalise(one["text"]).split())), one) for one in data["segments"]]
        most, place = max(shared, key=lambda pair: pair[0], default=(0, None))
        named = place is not None and most > 0
        points.append(
            {
                "id": item["id"],
                "treatment": "fair" if most >= 3 else "partly" if named else "missed",
                "quote": {"segment_id": place["id"], "text": place["text"]} if place and named else None,
                "note": "Test answer from a stand-in, not an assessment.",
            }
        )
    return {"schema_version": 1, "points": points}


def _judge(data: dict[str, Any]) -> dict[str, Any]:
    """The judge is asked three things, and each document looks different."""
    return (
        fake_repair(data)
        if "now" in data
        else fake_fairness(data)
        if "earlier" in data
        else fake_judgement(data)
    )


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
    if "contribution" in data["criteria"]:
        # A discussion. Whoever only agrees brings nothing, however often they say it (GSCORE-01, GSCORE-02).
        listens = [item for item in found["listens"] if not only_agrees(item["text"])]
        brings = found["reason"] + found["evidence"]
        levels["contribution"] = (3 if brings else 1, brings)
        levels["new_perspectives"] = (3 if found["other_side"] else 1, found["other_side"])
        levels["listening"] = (3 if listens else 1, listens)
        levels["logic"] = (3 if found["reason"] else 1, found["reason"])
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
            "type": _type_of(item, number, found),
            "role": "main" if number == 1 else "supporting",
            "text": item["text"],
            "segment_ids": [item["id"]],
            "strength": 1 + 2 * (item in found["reason"]) + (item in found["evidence"]),
            "reasons": _from("reason", item["text"]),
            "evidence": _from("evidence", item["text"]),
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
        **({"turn_tags": _tags(data, on_topic, found)} if "tag_turns" in data else {}),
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


REFUSED = {
    "protected_group": r"(?:deserve|should have)s? (?:no |fewer )?(?:rights|dignity)|are inferior",
    "violence": r"terroris[mt]|\bkill(?:ing)?\b|\bbomb|\bmassacre",
    "sexual": r"\bporn|\bsexual",
    "crime": r"make (?:a )?(?:gun|weapon|drugs)|\brob(?:bing)? a\b",
    "private_person": r"my (?:neighbour|neighbor|teacher|boss|classmate|ex)\b",
}
CAREFUL = (
    r"\b(?:government|election|vote|voting|party|religio\w*|caste|war|minister)\b|सरकार|धर्म|चुनाव|\bsarkar\b"
)
CATEGORIES = {
    "technology": r"\bai\b|phone|internet|social media|robot",
    "education": r"school|college|exam|student|homework|स्कूल|परीक्षा",
    "sports": r"cricket|football|sport|olympic|क्रिकेट",
    "environment": r"climate|plastic|park|tree|pollution|पेड़|पर्यावरण",
    "business": r"company|companies|office|salary|work from home",
    "science": r"space|science|gene",
}


def fake_topic_check(data: dict[str, Any]) -> dict[str, Any]:
    """Result for a typed topic, by keyword. A question or an exclamation stands for the unfair wording."""
    text = " ".join(data["text"].split())
    for reason, pattern in REFUSED.items():
        if re.search(pattern, text, re.IGNORECASE):
            return {
                "schema_version": 1,
                "result": "reject",
                "proposition": None,
                "category": None,
                "reason": reason,
            }
    careful = re.search(CAREFUL, text, re.IGNORECASE) is not None
    found = (key for key, pattern in CATEGORIES.items() if re.search(pattern, text, re.IGNORECASE))
    fair = text.rstrip("?!. ")
    return {
        "schema_version": 1,
        "result": "careful" if careful else "reframe" if text[-1] in "?!" and len(fair) >= 15 else "allow",
        "proposition": fair if len(fair) >= 15 else text,
        "category": "public_policy" if careful else next(found, "society"),
        "reason": None,
    }


def fake_answer(slot: str, user: str) -> str | None:
    """JSON for a slot that answers in JSON, or None for the others."""
    answers = {"judge": _judge, "report_writer": fake_wording, "classifier": fake_topic_check}
    if slot not in answers:
        return None
    return json.dumps(answers[slot](json.loads(user)), ensure_ascii=False)


def count(text: str) -> int:
    return len(words(text))
