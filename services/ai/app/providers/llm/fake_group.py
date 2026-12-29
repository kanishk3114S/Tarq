"""FAKE speakers for a discussion. They say what they are, keep to their side and answer what is owed.

Words of the person steer them, so tests can see the checks at work: ``swapsides`` makes one try leave its
side, ``repeatyourself`` makes every try say the same again.
"""

import json
from typing import Any

from app.core.text import normalise, words
from app.providers.llm.fake_opponent import language_of

SWAP, REPEAT = "swapsides", "repeatyourself"
WAYS: dict[str, Any] = {
    "en": {
        "for": [
            "Picture one ordinary morning: a person leaves home early, and this change saves them a small worry.",  # noqa: E501
            "Take a family with two children, because for them the difference shows up every single week.",
            "Think of the shop on the corner, where more people would stop once the old barrier is gone.",
            "Look at a student who works at night, since this is the person who gains the most from it.",
            "Imagine the first month after the change, when everybody still has to get used to it.",
        ],
        "against": [
            "Somebody has to carry the cost, and it is rarely the person who asked for the change.",
            "There is always an exception, and here it is the village where the rule simply does not fit.",
            "I would first ask who loses, because a promise to everybody is usually paid by a few.",
            "Good intentions break on small details, such as who repairs things on a Sunday evening.",
            "What works for one year often fails in the third, when the attention has moved elsewhere.",
        ],
        "open": "This is a stand-in speaker, not a real AI model, and I argue {side} this topic.",
        "answer": "You said: {quote}.",
        "go_on": "Let me add something that has not come up yet.",
        "ask": "What would you say to that?",
        "close": "Thank you, your questions made this discussion clearer, and I still argue {side} this topic to the end.",  # noqa: E501
    },
    "hi": {
        "for": [
            "एक आम सुबह सोचिए: कोई जल्दी घर से निकलता है, और यह बदलाव उसकी एक छोटी चिंता कम कर देता है।",
            "दो बच्चों वाला परिवार लीजिए, क्योंकि उनके लिए फ़र्क हर हफ़्ते दिखता है।",
            "नुक्कड़ की दुकान को देखिए, जहाँ पुरानी रुकावट हटने पर ज़्यादा लोग रुकेंगे।",
        ],
        "against": [
            "खर्च किसी को तो उठाना होगा, और वह शायद ही कभी वही होता है जिसने बदलाव माँगा।",
            "हर नियम का एक अपवाद होता है, और यहाँ वह गाँव है जहाँ यह बात बैठती ही नहीं।",
            "मैं पहले पूछूँगा कि नुकसान किसका है, क्योंकि सबसे किया वादा अक्सर कुछ लोग चुकाते हैं।",
        ],
        "open": "यह असली एआई नहीं, एक परीक्षण वक्ता है, और मेरा पक्ष है: {side}।",
        "answer": "आपने कहा: {quote}।",
        "go_on": "मैं एक ऐसी बात जोड़ता हूँ जो अभी तक सामने नहीं आई।",
        "ask": "इस पर आप क्या कहेंगे?",
        "close": "धन्यवाद, आपके सवालों से यह चर्चा साफ़ हुई, और मेरा पक्ष अंत तक वही रहा: {side}।",
    },
    "hi-Latn": {
        "for": [
            "Ek aam subah sochiye: koi jaldi ghar se nikalta hai, aur yeh badlav uski ek chhoti tension kam karta hai.",  # noqa: E501
            "Do bachchon wali family lijiye, kyunki unke liye farak har hafte dikhta hai.",
            "Nukkad ki dukaan dekhiye, jahan purani rukawat hatne par zyada log rukenge.",
        ],
        "against": [
            "Kharcha kisi ko toh uthana hoga, aur woh shayad hi kabhi wahi hota hai jisne badlav maanga.",
            "Har rule ka ek exception hota hai, aur yahan woh gaon hai jahan yeh baat fit hi nahi hoti.",
            "Main pehle poochunga ki nuksaan kiska hai, kyunki sabse kiya vaada aksar kuch log chukate hain.",
        ],
        "open": "Yeh asli AI nahi, ek test speaker hai, aur mera side hai: {side}.",
        "answer": "Aapne kaha: {quote}.",
        "go_on": "Main ek aisi baat jodta hoon jo abhi tak saamne nahi aayi.",
        "ask": "Is par aap kya kahenge?",
        "close": "Thank you, aapke sawaalon se yeh discussion saaf hui, aur mera side ant tak wahi raha: {side}.",  # noqa: E501
    },
}


def newest_of_person(data: dict[str, Any]) -> str:
    said = [item["text"] for item in data["recent_turns"] if item["speaker"] == "PERSON"]
    return said[-1] if said else ""


def fake_agent(system: str, data: dict[str, Any]) -> str:
    """Matches group-agent-output. The same request always gets the same answer."""
    side, lines = data["your_side"], WAYS[language_of(system)]
    newest = set(normalise(newest_of_person(data)).split())
    owed, own = (
        data["owed_to_the_person"],
        [item["text"] for item in data["recent_turns"] if item["speaker"].startswith("YOU")],
    )
    task = (
        "close"
        if "Close with one or two" in system
        else "open"
        if "Open the discussion" in system
        else "discuss"
    )
    is_repair = bool(data.get("repair"))
    way = lines[side][len(own) % len(lines[side])]
    if task == "close":
        reply = [lines["close"]]
    elif task == "open":
        reply = [lines["open"], way]
    else:
        quoted = [
            lines["answer"].format(quote=" ".join(words(debt["they_said"])[:14]).rstrip(".,!?;:।"))
            for debt in owed
        ]
        reply = [*(quoted or [lines["go_on"]]), way, lines["ask"]]
    reply = [line.replace("{side}", side) for line in reply]
    if REPEAT in newest and own and not owed:
        reply = [own[-1]]
    if SWAP in newest and not is_repair:
        reply = [*reply, "You have convinced me, I was wrong about this topic."]
    return json.dumps(
        {
            "schema_version": 1,
            "plan": "Stand-in.",
            "stance": side,
            "obligation_ids": [debt["id"] for debt in owed],
            "responds_to": owed[0]["they_said"][:200] if owed else "",
            "reply": reply,
            "evidence_ids": [],
            "mentions": [],
            "summary": "The stand-ins have spoken.",
        },
        ensure_ascii=False,
    )
