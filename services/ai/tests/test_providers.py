"""Live adapters against a scripted network. Nothing here reaches the internet."""

import asyncio
import base64
import io
import json
import math
import wave
from array import array

import httpx
import pytest
from pydantic import SecretStr

from app.core.circuit_breaker import CircuitBreaker
from app.core.config import ConfigError
from app.core.contracts import contract_issues, contract_schema
from app.core.product_config import PRODUCT_CONFIG_DIR
from app.providers.base import LLMChunk, LLMRequest, LLMResult, ProviderError, STTRequest, TTSRequest
from app.providers.http import ProviderHttp
from app.providers.llm.anthropic import AnthropicProvider
from app.providers.llm.fallback import FallbackLLMProvider
from app.providers.llm.schema import provider_schema
from app.providers.prices import cost_usd
from app.providers.registry import build_providers
from app.providers.stt.audio import NotWav, plan_pieces, read_wav
from app.providers.stt.deepgram import DeepgramSTTProvider
from app.providers.stt.fake import FakeSTTProvider
from app.providers.stt.routing import NoSpeech, transcribe
from app.providers.stt.sarvam import SarvamSTTProvider
from app.providers.tts.sarvam import SarvamTTSProvider
from tests.conftest import make_settings

SECRET = SecretStr("not-a-real-key")
ASK = LLMRequest(slot="judge", system="rules", user="data", max_output_tokens=100, temperature=0.7)


class Network:
    """Replies in order and keeps every request."""

    def __init__(self, *replies):
        self.replies = list(replies)
        self.requests = []
        self.waits = []

    async def __call__(self, request):
        self.requests.append(request)
        reply = self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        if isinstance(reply, Exception):
            raise reply
        if callable(reply):
            return await reply(request)
        return reply

    async def sleep(self, seconds):
        self.waits.append(seconds)

    def http(self, **options):
        options = {"timeout_s": 5, "retries": 2, **options}
        return ProviderHttp("vendor", transport=httpx.MockTransport(self), sleep=self.sleep, **options)


def claude(text="{}", stop="end_turn"):
    content = [{"type": "thinking", "thinking": ""}, {"type": "text", "text": text}]
    usage = {"input_tokens": 1000, "output_tokens": 200}
    return httpx.Response(200, json={"content": content, "stop_reason": stop, "usage": usage})


def llm(network, **options):
    return AnthropicProvider(network.http(**options), api_key=SECRET, model="claude-sonnet-5-6")


async def test_claude_request_and_cost():
    network = Network(claude("hello"))
    result = await llm(network).generate(
        LLMRequest(
            **{name: getattr(ASK, name) for name in ("slot", "system", "user", "max_output_tokens")},
            json_schema=contract_schema("judge-output"),
        )
    )
    request = network.requests[0]
    body = json.loads(request.content)
    assert request.headers["anthropic-version"] == "2026-10-21"
    assert request.headers["x-api-key"] == "not-a-real-key"
    assert "temperature" not in body
    assert body["max_tokens"] > 100
    assert body["output_config"]["effort"] == "low"
    assert body["output_config"]["format"]["type"] == "json_schema"
    assert (result.text, result.cost_usd) == ("hello", pytest.approx(0.004))


def test_the_schema_sent_to_the_provider_uses_only_what_it_accepts():
    text = json.dumps(provider_schema(contract_schema("judge-output")))
    for word in ("minimum", "maximum", "maxItems", "minLength", "allOf", '"if"', "$schema"):
        assert word not in text
    level = provider_schema(contract_schema("judge-output"))["properties"]["criteria"]["items"]["properties"][
        "level"
    ]
    assert level == {"type": "integer", "enum": [0, 1, 2, 3, 4, 5]}
    assert provider_schema(
        {"anyOf": [{"type": "null"}, {"type": "string", "minLength": 2}], "minItems": 3}
    ) == {"anyOf": [{"type": "null"}, {"type": "string"}]}


async def test_only_what_may_work_later_is_tried_again():
    network = Network(httpx.Response(529), httpx.Response(429, headers={"retry-after": "3"}), claude("ok"))
    assert (await llm(network).generate(ASK)).text == "ok"
    assert 0.3 < network.waits[0] < 0.7
    assert network.waits[1] == 3
    for reply in (
        httpx.Response(400),
        httpx.Response(401),
        httpx.Response(500, headers={"x-should-retry": "false"}),
    ):
        network = Network(reply)
        with pytest.raises(ProviderError):
            await llm(network).generate(ASK)
        assert len(network.requests) == 1


async def test_a_long_wait_is_not_waited_for():
    network = Network(httpx.Response(429, headers={"retry-after": "600"}))
    with pytest.raises(ProviderError) as caught:
        await llm(network).generate(ASK)
    assert (caught.value.kind, len(network.requests)) == ("rate_limited", 1)


@pytest.mark.parametrize(
    ("reply", "kind", "calls"),
    [
        (httpx.ReadTimeout("x"), "timeout", 3),
        (httpx.ConnectError("x"), "unavailable", 3),
        (httpx.Response(200, text="<html>"), "malformed", 3),
        (httpx.Response(200, json=[1]), "malformed", 3),
        (httpx.Response(200, json={"content": []}), "malformed", 1),
        (claude("half", "max_tokens"), "malformed", 1),
        (claude("", "end_turn"), "malformed", 1),
        (claude("no", "refusal"), "refused", 1),
    ],
)
async def test_every_failure_has_a_kind_and_hides_the_content(reply, kind, calls, caplog):
    network = Network(reply)
    with pytest.raises(ProviderError) as caught:
        await llm(network).generate(ASK)
    assert (caught.value.kind, len(network.requests)) == (kind, calls)
    assert str(caught.value) == f"vendor: {kind}"
    for secret in ("not-a-real-key", "rules", "data"):
        assert secret not in caplog.text


async def test_a_hanging_provider_is_cut_off():
    async def hang(_):
        await asyncio.sleep(10)

    with pytest.raises(ProviderError, match="timeout"):
        await llm(Network(hang), timeout_s=0.05, retries=0).generate(ASK)


async def test_a_provider_that_is_down_is_left_alone():
    network = Network(httpx.Response(503))
    provider = llm(network, retries=0, breaker=CircuitBreaker(min_calls=3))
    for _ in range(3):
        with pytest.raises(ProviderError, match="unavailable"):
            await provider.generate(ASK)
    with pytest.raises(ProviderError, match="open"):
        await provider.generate(ASK)
    with pytest.raises(ProviderError, match="open"):
        await anext(provider.stream(ASK))
    assert len(network.requests) == 3


async def test_our_own_mistakes_do_not_open_the_breaker():
    provider = llm(Network(httpx.Response(400)), retries=0, breaker=CircuitBreaker(min_calls=2))
    for _ in range(4):
        with pytest.raises(ProviderError, match="rejected"):
            await provider.generate(ASK)


def events(*items):
    lines = [f"event: {item['type']}\ndata: {json.dumps(item)}\n\n" for item in items]
    return httpx.Response(200, text="".join(lines))


def delta(text):
    return {"type": "content_block_delta", "delta": {"type": "text_delta", "text": text}}


THINKING = {"type": "content_block_delta", "delta": {"type": "signature_delta", "signature": "x"}}
STOP = {"type": "message_stop"}


async def test_streaming_passes_text_on_as_it_comes():
    network = Network(events({"type": "ping"}, THINKING, delta("Hel"), delta("lo"), STOP))
    assert [chunk.text async for chunk in llm(network).stream(ASK)] == ["Hel", "lo"]
    assert json.loads(network.requests[0].content)["stream"] is True


@pytest.mark.parametrize(
    ("reply", "kind"),
    [
        (events(delta("a"), {"type": "error"}), "unavailable"),
        (events(delta("a")), "unavailable"),
        (events({"type": "message_delta", "delta": {"stop_reason": "refusal"}}), "refused"),
        (httpx.Response(200, text="data: {oops\n\n"), "malformed"),
        (httpx.Response(429), "rate_limited"),
        (httpx.ReadTimeout("x"), "timeout"),
        (httpx.ConnectError("x"), "unavailable"),
    ],
)
async def test_a_broken_stream_never_looks_finished(reply, kind):
    with pytest.raises(ProviderError) as caught:
        [chunk async for chunk in llm(Network(reply)).stream(ASK)]
    assert caught.value.kind == kind


async def test_a_listener_who_leaves_is_not_a_failure():
    breaker = CircuitBreaker(min_calls=1)
    stream = llm(Network(events(delta("a"), delta("b"), STOP)), breaker=breaker).stream(ASK)
    await anext(stream)
    await stream.aclose()
    assert breaker.state == "closed"


class Stub:
    def __init__(self, *texts, error=None):
        self.texts, self.error = texts, error

    async def generate(self, request):
        if self.error:
            raise self.error
        return LLMResult(self.texts[0], 1, 1)

    async def stream(self, request):
        for text in self.texts:
            yield LLMChunk(text)
        if self.error:
            raise self.error


async def test_the_fallback_answers_only_before_the_first_words():
    down = ProviderError("unavailable", "x")
    assert (await FallbackLLMProvider(Stub(error=down), Stub("b")).generate(ASK)).text == "b"
    assert (await FallbackLLMProvider(Stub("a"), Stub("b")).generate(ASK)).text == "a"
    assert [chunk.text async for chunk in FallbackLLMProvider(Stub(error=down), Stub("b")).stream(ASK)] == [
        "b"
    ]
    with pytest.raises(ProviderError):
        [chunk async for chunk in FallbackLLMProvider(Stub("a", error=down), Stub("b")).stream(ASK)]


def test_costs_come_from_the_price_file():
    assert cost_usd({"stt.sarvam": 60_000}) == pytest.approx(0.49 / 95, abs=1e-6)
    assert cost_usd({"tts.sarvam_bulbul_v4_flash": 1000}) == pytest.approx(2 / 95, abs=1e-6)
    assert cost_usd({"llm.unknown.input": 5}) is None
    assert cost_usd({"storage.r2": 5}) is None


RATE = 8000


def wav(*parts, channels=1, width=2):
    """Parts are (milliseconds, loud?)."""
    samples = array("h")
    for length, loud in parts:
        for index in range(RATE * length // 1000):
            samples.extend([int(9000 * math.sin(index / 3)) if loud else 0] * channels)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(channels)
        output.setsampwidth(width)
        output.setframerate(RATE)
        output.writeframes(samples.tobytes())
    return buffer.getvalue()


def test_wav_reading():
    assert read_wav(wav((1000, True), channels=2)).duration_ms == 1000
    for data in (b"not audio", wav((100, True), width=1)):
        with pytest.raises(NotWav):
            read_wav(data)


def test_long_audio_is_cut_at_a_pause_or_overlaps():
    paused = read_wav(wav((8000, True), (400, False), (5000, True)))
    first, second = plan_pieces(paused.loudness(), paused.duration_ms, 10_000)
    assert 8000 < first.end_ms < 8400
    assert (second.start_ms, second.end_ms, second.overlaps) == (first.end_ms, 13_400, False)
    steady = read_wav(wav((25_000, True)))
    pieces = plan_pieces(steady.loudness(), steady.duration_ms, 10_000)
    assert [(piece.start_ms, piece.overlaps) for piece in pieces] == [
        (0, False),
        (9500, True),
        (19_000, True),
    ]


SAID = {
    "transcript": "hello there friend",
    "language_code": "en-IN",
    "language_probability": 0.9,
    "words": None,
}


def timed(*texts):
    words = [
        {"text": text, "start": index * 0.5, "end": index * 0.5 + 0.4} for index, text in enumerate(texts)
    ]
    return httpx.Response(200, json={"transcript": " ".join(texts), "language_code": "hi-IN", "words": words})


def sarvam(network):
    return SarvamSTTProvider(network.http(), api_key=SECRET, model="saaras:v4")


@pytest.mark.parametrize(
    ("language", "roman", "mode", "code"),
    [
        ("en", True, "transcribe", "en-IN"),
        ("hi", True, "transcribe", "hi-IN"),
        ("hi-Latn", True, "translit", "hi-IN"),
        ("hi-Latn", False, "codemix", "hi-IN"),
        (None, True, "transcribe", "unknown"),
    ],
)
async def test_sarvam_request(language, roman, mode, code):
    network = Network(httpx.Response(200, json=SAID))
    result = await transcribe(sarvam(network), STTRequest(wav((900, True)), "audio/wav", language, roman))
    sent = network.requests[0].content.decode("latin-1")
    assert mode in sent
    assert code in sent
    assert (result.text, result.audio_duration_ms, result.confidence, result.words) == (
        "hello there friend",
        900,
        None,
        None,
    )
    assert contract_issues("transcript", result.as_contract()) == []


async def test_long_speech_is_joined_with_times_from_the_start():
    network = Network(timed("one", "two.", "three"), timed("three", "four"))
    result = await transcribe(sarvam(network), STTRequest(wav((40_000, True)), "audio/wav", "hi-Latn"))
    assert result.text == "one two. three four"
    assert [item.id for item in result.segments] == ["s1", "s2", "s3"]
    assert result.segments[-1].start_ms >= 29_500
    assert result.words is not None
    assert len(result.words) == 4
    assert contract_issues("transcript", result.as_contract()) == []


async def test_a_failed_piece_fails_the_whole_thing():
    network = Network(httpx.Response(400))
    with pytest.raises(ProviderError, match="rejected"):
        await transcribe(sarvam(network), STTRequest(wav((40_000, True)), "audio/wav"))


async def test_silence_is_never_sent_or_invented():
    network = Network(httpx.Response(200, json=SAID))
    with pytest.raises(NoSpeech):
        await transcribe(sarvam(network), STTRequest(wav((3000, False)), "audio/wav"))
    assert network.requests == []
    network = Network(httpx.Response(200, json={**SAID, "transcript": " ... "}))
    with pytest.raises(NoSpeech):
        await transcribe(sarvam(network), STTRequest(b"webm bytes", "audio/webm"))


async def test_sarvam_malformed():
    with pytest.raises(ProviderError, match="malformed"):
        await sarvam(Network(httpx.Response(200, json={"ok": 1}))).transcribe(STTRequest(b"x", "audio/webm"))


def deepgram_reply(text="namaste dosto", languages=("hi", "en")):
    best = {
        "transcript": text,
        "languages": list(languages),
        "words": [{"word": "namaste", "start": 0.1, "end": 0.5}],
    }
    rows = [
        {"start": 0.1, "end": 1.1, "confidence": 0.8, "transcript": text},
        {"start": 1.1, "end": 2.1, "confidence": 0.6, "transcript": "x"},
    ]
    body = {
        "metadata": {"duration": 2.5},
        "results": {"channels": [{"alternatives": [best]}], "utterances": rows},
    }
    return httpx.Response(200, json=body)


@pytest.mark.parametrize(
    ("text", "languages", "expected"),
    [("namaste", ("hi",), "hi-Latn"), ("नमस्ते", ("hi",), "hi"), ("hello", ("en",), "en")],
)
async def test_deepgram(text, languages, expected):
    network = Network(deepgram_reply(text, languages))
    provider = DeepgramSTTProvider(network.http(), api_key=SECRET, model="nova-3")
    result = await provider.transcribe(STTRequest(b"abc", "audio/webm", keywords=("panchayat",)))
    query = network.requests[0].url.params
    assert (query["language"], query["keyterm"]) == ("multi", "panchayat")
    assert network.requests[0].content == b"abc"
    assert (result.language, result.audio_duration_ms) == (expected, 2500)
    assert result.confidence == pytest.approx(0.7)
    assert contract_issues("transcript", result.as_contract()) == []


async def test_deepgram_malformed():
    provider = DeepgramSTTProvider(
        Network(httpx.Response(200, json={})).http(), api_key=SECRET, model="nova-3"
    )
    with pytest.raises(ProviderError, match="malformed"):
        await provider.transcribe(STTRequest(b"abc", "audio/webm", "en"))


async def test_speech_output():
    audio = base64.b64encode(wav((700, True))).decode()
    network = Network(httpx.Response(200, json={"audios": [audio]}))
    voice = SarvamTTSProvider(network.http(), api_key=SECRET, model="bulbul:v4-flash")
    result = await voice.synthesize(TTSRequest("Namaste", "aparna_hi_customer", "hi", speed=9))
    assert (result.duration_ms, json.loads(network.requests[0].content)["pace"]) == (700, 2.0)
    with pytest.raises(ProviderError, match="rejected"):
        await voice.synthesize(TTSRequest("Namaste", "a-cloned-voice", "hi"))
    broken = SarvamTTSProvider(
        Network(httpx.Response(200, json={"audios": ["???"]})).http(), api_key=SECRET, model="m"
    )
    with pytest.raises(ProviderError, match="malformed"):
        await broken.synthesize(TTSRequest("Namaste", "aparna_hi_customer", "hi"))


async def test_the_fake_ear_matches_the_contract():
    result = await transcribe(FakeSTTProvider("ci"), STTRequest(b"x", "audio/webm"))
    assert contract_issues("transcript", result.as_contract()) == []


def live_config(tmp_path, **changes):
    config = json.loads((PRODUCT_CONFIG_DIR / "providers.json").read_text(encoding="utf-8"))
    config["slots"]["judge"].update(
        provider="anthropic", model="claude-sonnet-5-6", effort="medium", fallback_slot="classifier"
    )
    config["stt"].update(provider="sarvam", model="saaras:v4")
    config["tts"].update(provider="sarvam", model="bulbul:v4-flash")
    config["slots"]["judge"].update(changes)
    path = tmp_path / "providers.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    keys = {f"{kind}_primary_api_key": "not-a-real-key" for kind in ("llm", "stt", "tts")}
    return make_settings(provider_config_path=path, allow_live_providers=True, **keys)


@pytest.mark.usefixtures("paid")
async def test_live_providers_are_built_from_configuration(tmp_path):
    network = Network(claude("yes"))
    providers = build_providers(live_config(tmp_path), transport=httpx.MockTransport(network))
    assert (await providers.llm["judge"].generate(ASK)).text == "yes"
    assert json.loads(network.requests[0].content)["output_config"]["effort"] == "medium"
    assert isinstance(providers.stt, SarvamSTTProvider)
    assert isinstance(providers.tts, SarvamTTSProvider)
    assert "not-a-real-key" not in repr(providers)
    await providers.close()


@pytest.mark.usefixtures("paid")
@pytest.mark.parametrize("second", ["judge", "nobody"])
def test_a_fallback_must_be_another_known_slot(tmp_path, second):
    with pytest.raises(ConfigError, match="fallback"):
        build_providers(live_config(tmp_path, fallback_slot=second))
