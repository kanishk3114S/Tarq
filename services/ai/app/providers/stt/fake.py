"""FAKE test double. It returns a fixed transcript and never listens to the audio.

The text says what it is, so nobody takes it for their own words.
"""

from app.core.config import AppEnv
from app.providers.base import NormalizedTranscript, STTCapabilities, STTRequest, TranscriptSegment
from app.providers.guard import refuse_in_production

TEXTS = {
    "en": (
        "This is a fixed test transcript, and the stand-in for speech recognition wrote it.",
        "I chose my side because the reasons for it are stronger, and a rule should help the people who live with it.",  # noqa: E501
        "For example, in my school a small change like this helped quiet students to take part.",
        "Some people say that it costs too much, but doing nothing also has a cost that nobody counts.",
        "It works only if everybody knows the rule and it is checked again after a year.",
        "In the end, that is why I still support my side of this topic.",
    ),
    "hi": (
        "यह एक तय परीक्षण पाठ है, जिसे आवाज़ पहचानने वाले परीक्षण साधन ने लिखा है।",
        "मैंने अपना पक्ष इसलिए चुना क्योंकि उसके कारण ज़्यादा मज़बूत हैं और नियम लोगों के काम आना चाहिए।",
        "उदाहरण के लिए, मेरे स्कूल में ऐसे छोटे बदलाव से चुप रहने वाले बच्चे भी बोलने लगे।",
        "कुछ लोग कहते हैं कि इसमें खर्च बहुत है, लेकिन कुछ न करने की भी कीमत होती है।",
        "इसलिए मैं इस विषय पर अपने पक्ष के साथ हूँ।",
    ),
    "hi-Latn": (
        "Yeh ek fixed test transcript hai, jise speech recognition ke stand-in ne likha hai.",
        "Maine apna side isliye chuna kyunki uske reasons zyada strong hain aur rule logon ke kaam aana chahiye.",  # noqa: E501
        "Jaise ki mere school mein aise chhote change se chup rehne wale students bhi bolne lage.",
        "Kuch log kehte hain ki ismein kharcha bahut hai, lekin kuch na karne ki bhi keemat hoti hai.",
        "Isliye main is topic par apne side ke saath hoon.",
    ),
}
SEGMENT_MS = 4000


class FakeSTTProvider:
    capabilities = STTCapabilities(
        languages=("en", "hi", "hi-Latn"),
        max_seconds=600,
        word_timestamps=False,
        verbatim=True,
        confidence=False,
    )

    def __init__(self, app_env: AppEnv) -> None:
        refuse_in_production(app_env, "FakeSTTProvider")

    async def transcribe(self, request: STTRequest) -> NormalizedTranscript:
        language = request.language if request.language in TEXTS else "en"
        lines = TEXTS[language or "en"]
        return NormalizedTranscript(
            text=" ".join(lines),
            language=language or "en",
            language_confidence=None,
            segments=tuple(
                TranscriptSegment(f"s{at + 1}", at * SEGMENT_MS, (at + 1) * SEGMENT_MS, line)
                for at, line in enumerate(lines)
            ),
            words=None,
            audio_duration_ms=len(lines) * SEGMENT_MS,
            provider="fake",
            model="fake-stt-1",
            mode="fixed",
            is_verbatim=True,
        )
