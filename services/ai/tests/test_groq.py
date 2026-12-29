"""The free setup: Groq adapters, the lock on paid providers, and a scoring run that spans days."""

import json
import math
from typing import Any

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import ConfigError
from app.core.contracts import contract_schema
from app.core.logging import JsonFormatter
from app.core.product_config import PRODUCT_CONFIG_DIR, load_checked, load_rubrics
from app.evals.calibration import PAUSE_S, Paused, score_all
from app.evals.datasets import read_dataset, starter
from app.evals.setup import build_evaluator
from app.evaluation.prepare import prepare
from app.evaluation.requests import judge_messages
from app.graphs import group_speaker as turns
from app.providers.base import LLMRequest, ProviderError, STTRequest
from app.providers.http import error_for
from app.providers.llm.fake import FakeLLMProvider
from app.providers.llm.groq import MIN_ANSWER, GroqProvider, estimate_tokens
from app.providers.llm.schema import strict_schema
from app.providers.registry import build_providers
from app.providers.stt.groq import MAX_BYTES, ROMAN_STYLE, GroqSTTProvider
from tests.conftest import make_settings
from tests.test_group import FIRST, SECOND, play
from tests.test_group import answer as agent_answer
from tests.test_group import ask as ask_group
from tests.test_providers import Network

SECRET = SecretStr("not-a-real-key")
ASK = LLMRequest(slot="judge", system="rules", user="data", max_output_tokens=4000, temperature=0)


def answer(text: Any = "{}", finish="stop", **message):
    choice = {"message": {"role": "assistant", "content": text, **message}, "finish_reason": finish}
    return httpx.Response(
        200, json={"choices": [choice], "usage": {"prompt_tokens": 1000, "completion_tokens": 200}}
    )


def llm(network, **options):
    return GroqProvider(
        network.http(), api_key=SECRET, model="openai/gpt-oss-120b", tokens_per_minute=8000, **options
    )


async def test_the_request_and_its_price():
    network = Network(answer("hello"))
    result = await llm(network, effort="medium").generate(
        LLMRequest("judge", "rules", "data", 4000, 0, contract_schema("judge-output"))
    )
    request = network.requests[0]
    body = json.loads(request.content)
    assert request.headers["authorization"] == "Bearer not-a-real-key"
    assert body["messages"] == [
        {"role": "system", "content": "rules"},
        {"role": "user", "content": "data"},
    ]
    assert (body["reasoning_effort"], body["include_reasoning"], body["temperature"]) == ("medium", False, 0)
    assert body["response_format"]["json_schema"]["strict"] is True
    assert (result.text, result.cost_usd, result.input_tokens) == ("hello", 0, 1000)


@pytest.mark.parametrize(
    "contract", ["judge-output", "report-writer-output", "topic-check-output", "group-agent-output"]
)
def test_strict_schemas_require_every_field(contract):
    def walk(node):
        if isinstance(node, list):
            for item in node:
                walk(item)
        if not isinstance(node, dict):
            return
        if "properties" in node:
            assert node["required"] == list(node["properties"])
            assert node["additionalProperties"] is False
            for item in node["properties"].values():
                assert "type" in item or "anyOf" in item
        assert "const" not in node
        assert not isinstance(node.get("type"), list)
        for value in node.values():
            walk(value)

    walk(strict_schema(contract_schema(contract)))


async def test_a_long_question_leaves_less_room_and_a_too_long_one_is_not_sent():
    network = Network(answer("ok"))
    long = LLMRequest("judge", "rules", "a" * 12_000, 4000)
    await llm(network).generate(long)
    room = json.loads(network.requests[0].content)["max_completion_tokens"]
    assert MIN_ANSWER <= room < 4000
    with pytest.raises(ProviderError) as caught:
        await llm(network).generate(LLMRequest("judge", "rules", "a" * 30_000, 4000))
    assert (caught.value.kind, len(network.requests)) == ("rejected", 1)
    assert estimate_tokens("नमस्ते") > estimate_tokens("namaste")


def test_every_example_debate_fits_the_free_limit():
    limit = json.loads((PRODUCT_CONFIG_DIR / "providers.groq.json").read_text(encoding="utf-8"))["slots"][
        "judge"
    ]
    schema = json.dumps(strict_schema(contract_schema("judge-output")))
    for item in read_dataset(starter()):
        request = item["request"]
        messages = judge_messages(
            request, prepare(request["turns"]), load_rubrics()["modes"][request["mode"]]
        )
        used = estimate_tokens("".join(messages) + schema)
        assert limit["tokens_per_minute"] - used >= limit["max_output_tokens"]


@pytest.mark.parametrize(
    ("reply", "kind"),
    [
        (answer("{", finish="length"), "malformed"),
        (answer(None), "malformed"),
        (answer(None, refusal="no"), "refused"),
        (httpx.Response(200, json={"choices": []}), "malformed"),
        (httpx.Response(413), "rejected"),
        (httpx.Response(429, headers={"retry-after": "3600"}), "rate_limited"),
    ],
)
async def test_failures_have_a_kind(reply, kind):
    network = Network(reply)
    with pytest.raises(ProviderError) as caught:
        await llm(network).generate(ASK)
    assert (caught.value.kind, len(network.requests)) == (kind, 1)


async def test_a_failed_call_logs_its_sizes_and_never_what_was_said(caplog):
    said = "my private argument"
    refusal = {"error": {"code": "json_validate_failed", "message": said, "failed_generation": said}}
    with pytest.raises(ProviderError) as caught:
        await llm(Network(httpx.Response(400, json=refusal))).generate(
            LLMRequest("judge", "rules", said, 4000, 0, contract_schema("judge-output"))
        )
    lines = [json.loads(JsonFormatter("test").format(record)) for record in caplog.records]
    failed = next(line for line in lines if line["event"] == "llm.failed")
    assert (caught.value.kind, failed["error_kind"], failed["code"]) == (
        "malformed",
        "malformed",
        "json_validate_failed",
    )
    assert failed["slot"] == "judge"
    assert failed["estimated_prompt_tokens"] + failed["room"] == 8000
    assert failed["max_completion_tokens"] <= failed["room"]
    assert said not in caplog.text + json.dumps(lines)
    assert "not-a-real-key" not in caplog.text + json.dumps(lines)


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"error": {"code": "rate_limit_exceeded"}}, "rate_limit_exceeded"),
        ({"error": {"code": "You said: my private argument"}}, None),
        ({"error": {"code": 7}}, None),
        ({"error": "text"}, None),
        ([], None),
    ],
)
def test_an_error_code_that_is_not_a_short_name_is_dropped(body, code):
    assert error_for(httpx.Response(400, json=body), "groq").code == code


async def test_the_limit_per_minute_is_waited_for():
    network = Network(httpx.Response(429, headers={"retry-after": "4"}), answer("ok"))
    assert (await llm(network).generate(ASK)).text == "ok"
    assert network.waits == [4]


async def test_a_wait_longer_than_the_whole_answer_may_take_is_said_at_once():
    """8,000 tokens a minute are soon gone. Nobody waits for something that cannot end well (LLM-05)."""
    network = Network(httpx.Response(429, headers={"retry-after": "3600"}), answer("too late"))
    with pytest.raises(ProviderError) as caught:
        await llm(network).generate(ASK)
    assert (caught.value.kind, caught.value.retry_after_s, network.waits) == ("rate_limited", 3600, [])


def row(text, start, end, sure=-0.1, silent=0.01):
    return {"text": text, "start": start, "end": end, "avg_logprob": sure, "no_speech_prob": silent}


def heard(*rows, words=()):
    return httpx.Response(
        200, json={"text": "ignored", "duration": 4.5, "language": "hindi", "segments": rows, "words": words}
    )


def ear(network):
    return GroqSTTProvider(network.http(), api_key=SECRET, model="whisper-large-v3")


@pytest.mark.parametrize(
    ("language", "roman", "sent", "styled"),
    [
        ("en", True, b"en", False),
        ("hi", True, b"hi", False),
        ("hi-Latn", True, b"hi", True),
        ("hi-Latn", False, b"hi", False),
    ],
)
async def test_the_speech_request(language, roman, sent, styled):
    network = Network(heard(row(" one", 0, 1)))
    result = await ear(network).transcribe(STTRequest(b"RIFF", "audio/wav", language, roman, ("internship",)))
    body = network.requests[0].content
    assert b'name="language"\r\n\r\n' + sent + b"\r\n" in body
    assert (ROMAN_STYLE.encode() in body) is styled
    assert b'filename="audio.wav"' in body
    assert b"internship" in body
    assert body.count(b'name="timestamp_granularities[]"') == 2
    assert result.language == language


async def test_words_invented_in_silence_are_left_out():
    words = [{"word": "Real", "start": 0.1, "end": 0.5}, {"word": "Thanks", "start": 3.1, "end": 3.5}]
    network = Network(
        heard(row(" Real words", 0, 2), row(" Thanks for watching", 3, 4, -1.4, 0.9), words=words)
    )
    result = await ear(network).transcribe(STTRequest(b"RIFF", "audio/webm;codecs=opus"))
    assert b'filename="audio.webm"' in network.requests[0].content
    assert b'name="language"' not in network.requests[0].content
    assert (result.text, [word.text for word in result.words or ()]) == ("Real words", ["Real"])
    assert result.segments[0].confidence == pytest.approx(math.exp(-0.1))
    assert result.audio_duration_ms == 4500


async def test_speech_failures():
    for reply in ({}, {"segments": [{}], "duration": 1}, {"segments": None, "duration": 1}):
        with pytest.raises(ProviderError, match="malformed"):
            await ear(Network(httpx.Response(200, json=reply))).transcribe(STTRequest(b"RIFF", "audio/wav"))
    network = Network(heard())
    with pytest.raises(ProviderError, match="rejected"):
        await ear(network).transcribe(STTRequest(b"0" * (MAX_BYTES + 1), "audio/wav"))
    assert network.requests == []


def free(**changes):
    path = PRODUCT_CONFIG_DIR / "providers.groq.json"
    return make_settings(provider_config_path=path, **changes)


async def test_one_key_opens_the_free_setup():
    network = Network(answer("yes"))
    providers = build_providers(
        free(allow_live_providers=True, llm_primary_api_key="not-a-real-key"),
        transport=httpx.MockTransport(network),
    )
    assert (await providers.llm["judge"].generate(ASK)).text == "yes"
    assert isinstance(providers.stt, GroqSTTProvider)
    assert "not-a-real-key" not in repr(providers)
    await providers.close()
    with pytest.raises(ConfigError, match="ALLOW_LIVE_PROVIDERS is false"):
        build_providers(free(llm_primary_api_key="not-a-real-key"))
    with pytest.raises(ConfigError, match="API key is missing"):
        build_providers(free(allow_live_providers=True))


@pytest.mark.parametrize(
    ("slot", "vendor", "message"),
    [("judge", "anthropic", "costs money"), ("opponent", "anthropic", "costs money")],
)
def test_what_the_free_setup_refuses(tmp_path, slot, vendor, message):
    config = json.loads((PRODUCT_CONFIG_DIR / "providers.groq.json").read_text(encoding="utf-8"))
    config["slots"][slot]["provider"] = vendor
    path = tmp_path / "providers.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    with pytest.raises(ConfigError, match=message):
        build_providers(
            make_settings(
                provider_config_path=path, allow_live_providers=True, llm_primary_api_key="not-a-real-key"
            )
        )


def test_nobody_who_speaks_or_judges_is_a_stand_in():
    """A person who switches to real models must not meet a stand-in in one of the rooms."""
    config = load_checked(PRODUCT_CONFIG_DIR / "providers.groq.json", "config/providers")
    vendors = {slot: options["provider"] for slot, options in config["slots"].items()}
    assert set(vendors.values()) == {"groq"}, vendors
    assert config["stt"]["provider"] == "groq"


def test_paid_providers_are_off():
    assert load_checked(PRODUCT_CONFIG_DIR / "budgets.json", "config/budgets")["paid_providers"] is False


class Judge:
    """Answers until its limit of the day is used up, and never the questions in ``missed``."""

    def __init__(self, version, limit, missed=()):
        self.version, self.limit, self.missed, self.asked = version, limit, missed, 0

    async def run(self, _request, audit=None):
        self.asked += 1
        if audit is not None:
            audit["quotes_rejected_count"] = 0
        failed = self.asked > self.limit or self.asked in self.missed
        return {
            "evaluator_version": self.version,
            "reason": "provider_failed" if failed else None,
            "n": self.asked,
            "criteria": [],
        }


async def test_a_scoring_run_goes_on_where_it_stopped(tmp_path):
    items = [{"id": name, "request": {}} for name in ("a", "b")]
    saved = tmp_path / "out" / "runs.jsonl"
    first, waits = Judge("v1", 3), []

    async def sleep(seconds):
        waits.append(seconds)

    with pytest.raises(Paused, match="3 of 4 are done"):
        await score_all(first, items, 2, saved, sleep)
    # Asked once more after a minute, and no more than that.
    assert (first.asked, waits) == (5, [PAUSE_S])
    second = Judge("v1", 9)
    runs = await score_all(second, items, 2, saved)
    assert ({name: len(rows) for name, rows in runs.items()}, second.asked) == ({"a": 2, "b": 2}, 1)
    changed = Judge("v2", 9)
    await score_all(changed, items, 2, saved)
    assert changed.asked == 4


async def test_one_missing_answer_does_not_end_a_scoring_run(tmp_path):
    items = [{"id": name, "request": {}} for name in ("a", "b")]
    saved, waits = tmp_path / "runs.jsonl", []

    async def sleep(seconds):
        waits.append(seconds)

    runs = await score_all(Judge("v1", 9, missed=(2,)), items, 1, saved, sleep)
    assert ({name: len(rows) for name, rows in runs.items()}, waits) == ({"a": 1, "b": 1}, [PAUSE_S])
    assert "provider_failed" not in saved.read_text(encoding="utf-8")


async def test_a_whole_debate_is_scored_through_the_free_setup():
    """From the request to the report. The stand-in writes the answers, in the envelope Groq documents."""
    stand_in = FakeLLMProvider("ci")
    slots = []

    async def reply(request):
        body = json.loads(request.content)
        slot = body["response_format"]["json_schema"]["name"]
        slots.append(slot)
        system, user = (message["content"] for message in body["messages"])
        contract = {"judge": "judge-output", "report_writer": "report-writer-output"}[slot]
        written = await stand_in.generate(LLMRequest(slot, system, user, 4000, 0, contract_schema(contract)))
        return answer(written.text)

    evaluator, providers = build_evaluator(
        free(allow_live_providers=True, llm_primary_api_key="not-a-real-key"),
        transport=httpx.MockTransport(Network(reply)),
    )
    item = next(item for item in read_dataset(starter()) if item["expect"]["status"] == "scored")
    result = await evaluator.run(item["request"])
    await providers.close()
    assert (result["status"], result["usage"]["cost_usd"]) == ("scored", 0)
    assert slots[0] == "judge"
    assert "report_writer" in slots


async def test_groq_answers_a_live_turn_in_one_piece():
    network = Network(answer("yes"))
    chunks = [chunk async for chunk in llm(network).stream(ASK)]
    assert [chunk.text for chunk in chunks] == ["yes"]
    assert chunks[0].result is not None
    assert len(network.requests) == 1


async def test_both_group_agents_ask_groq():
    """The whole way of one step with the real setup. Only the network is a pretend one."""
    asked = []

    async def reply(request):
        body = json.loads(request.content)
        asked.append(body)
        is_for = '"your_side": "for"' in body["messages"][1]["content"]
        written = {"reply": SECOND, "stance": "for"} if is_for else {"reply": FIRST, "stance": "against"}
        return answer(agent_answer(**written))

    providers = build_providers(
        free(allow_live_providers=True, llm_primary_api_key="not-a-real-key"),
        transport=httpx.MockTransport(Network(reply)),
    )
    lines = await play(providers.llm["group_agent"], ask_group({"type": "open"}, turns.new_state(4)))
    await providers.close()
    said = [line for line in lines if line["type"] == "reply.done" and line["speaker"] != "moderator"]
    assert {line["speaker"] for line in said} == {"agent_a", "agent_b"}
    assert not any("stand-in" in line["text"] for line in said)
    assert len(asked) == len(said)
    assert {body["model"] for body in asked} == {"openai/gpt-oss-120b"}
    assert all(body["response_format"]["json_schema"]["name"] == "group_agent" for body in asked)
    # Question and longest answer together stay inside the free limit of a minute.
    for body in asked:
        question = json.dumps([body["messages"], body["response_format"]], ensure_ascii=False)
        assert estimate_tokens(question) + body["max_completion_tokens"] <= 8000
