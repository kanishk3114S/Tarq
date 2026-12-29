"""FAKE opponent. It repeats a few of your words and says what it is. It understands nothing."""

import json
from typing import Any

from app.core.text import normalise, words

MOVES = ("attack_premise", "counterexample", "ask_evidence", "expose_contradiction", "press_unanswered")
LINES = {
    "en": {
        "open": [
            "This is the stand-in opponent, not a real AI model.",
            "I argue the other side of this topic, and one cost is already clear to me: somebody has to pay for the change.",  # noqa: E501
            "Who carries that cost, and why is it fair?",
        ],
        "turn": [
            "You said: {quote}.",
            "This stand-in cannot judge that, so here is a question every opponent would ask.",
            "What would have to be true for the opposite to be the better choice?",
        ],
        "unclear": [
            "I did not catch a clear point in that turn, so let us make it simpler and take one small step.",
            "What is the single best reason for your side?",
        ],
    },
    "hi": {
        "open": [
            "यह असली एआई नहीं, एक परीक्षण प्रतिद्वंद्वी है।",
            "मैं इस विषय के दूसरे पक्ष से बोल रहा हूँ, और एक कीमत मुझे साफ़ दिखती है: बदलाव का खर्च किसी को तो उठाना होगा।",
            "वह खर्च कौन उठाएगा, और यह सही क्यों है?",
        ],
        "turn": [
            "आपने कहा: {quote}।",
            "यह परीक्षण प्रतिद्वंद्वी इसे परख नहीं सकता, इसलिए वही सवाल जो हर विरोधी पूछेगा।",
            "किस हालत में इसका उल्टा बेहतर फ़ैसला होगा?",
        ],
        "unclear": [
            "इस बार मुझे कोई साफ़ बात समझ नहीं आई, तो चलिए इसे थोड़ा आसान बनाते हैं और एक कदम लेते हैं।",
            "आपके पक्ष का सबसे अच्छा कारण क्या है?",
        ],
    },
    "hi-Latn": {
        "open": [
            "Yeh asli AI nahi, ek test opponent hai.",
            "Main is topic ke doosre side se bol raha hoon, aur ek cost mujhe saaf dikhti hai: badlav ka kharcha kisi ko toh uthana hoga.",  # noqa: E501
            "Woh kharcha kaun uthayega, aur yeh fair kyun hai?",
        ],
        "turn": [
            "Aapne kaha: {quote}.",
            "Yeh test opponent ise judge nahi kar sakta, isliye wahi sawaal jo har opponent poochega.",
            "Kis situation mein iska ulta better choice hoga?",
        ],
        "unclear": [
            "Is baar mujhe koi clear point samajh nahi aaya, toh chaliye ise thoda simple banate hain.",
            "Aapke side ka sabse accha reason kya hai?",
        ],
    },
}


def language_of(system: str) -> str:
    """The prompt names the language in words."""
    if "Hinglish" in system or "Roman" in system:
        return "hi-Latn"
    return "hi" if "Hindi" in system else "en"


def fake_opponent(system: str, user: str) -> str:
    """Matches duo-opponent-output. The same request always gets the same answer."""
    data: dict[str, Any] = json.loads(user)
    lines = LINES[language_of(system)]
    newest = data.get("newest_turn")
    topic = {word for word in normalise(data["proposition"]).split() if len(word) > 3}
    if newest is None:
        kind, off_topic = "open", False
    else:
        # "Weather" is the agreed word for a turn that has nothing to do with the topic.
        off_topic = data["note"] is not None or (
            "weather" in normalise(newest).split() and not topic & set(normalise(newest).split())
        )
        kind = "unclear" if off_topic else "turn"
    quote = " ".join(words(newest or "")[:10]).rstrip(".,!?;: ")
    past = len((data.get("state") or {}).get("agent_claims", []))
    return json.dumps(
        {
            "schema_version": 1,
            "plan": "Stand-in.",
            "move": "clarify_prompt"
            if kind == "unclear"
            else MOVES[(data.get("round", 0) + past) % len(MOVES)],
            "responds_to": quote,
            "reply": [line.replace("{quote}", quote) for line in lines[kind]],
            "evidence_ids": [],
            "off_topic": off_topic,
            "ledger_update": {
                "user_claims": [{"text": quote}] if kind == "turn" and quote else [],
                "settled": [],
                "agent_claim": lines["open"][1] if kind == "open" else None,
                "question": lines[kind][-1],
                "summary": f"The person has made their point in round {data.get('round', 0)}.",
            },
        },
        ensure_ascii=False,
    )
