import json
from collections.abc import AsyncIterator

import pytest
from fastapi.testclient import TestClient

from app.api import routes
from app.core.middleware import MAX_BODY_BYTES
from app.providers.base import LLMChunk, LLMRequest, STTRequest, TTSRequest
from app.providers.llm.fake import SENTENCES, FakeLLMProvider
from app.providers.stt.fake import FakeSTTProvider
from app.providers.tts.fake import FakeTTSProvider
from tests.conftest import SKELETON_PATH, signed, skeleton_body


@pytest.fixture(autouse=True)
def no_delay(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(routes, "PACE_SECONDS", {"normal": 0.0, "slow": 0.0})


def stream(client: TestClient, **changes: object) -> list[dict[str, object]]:
    body = skeleton_body(**changes)
    response = client.post(SKELETON_PATH, content=body, headers=signed(SKELETON_PATH, body))
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/x-ndjson")
    return [json.loads(line) for line in response.text.splitlines()]


def test_stream_has_stage_three_sentences_and_done(client: TestClient) -> None:
    lines = stream(client)
    assert [line["type"] for line in lines] == ["stage", *["reply.sentence"] * 3, "done"]
    assert [line["text"] for line in lines[1:4]] == list(SENTENCES)


@pytest.mark.parametrize("start", [1, 2, 3])
def test_resume_sends_only_what_is_missing(client: TestClient, start: int) -> None:
    lines = stream(client, resume_from_index=start)
    assert [line["index"] for line in lines if line["type"] == "reply.sentence"] == list(range(start, 3))


def test_failure_after_headers_travels_as_a_line(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def broken(self: FakeLLMProvider, request: LLMRequest) -> AsyncIterator[LLMChunk]:
        yield LLMChunk(text="One.")
        raise RuntimeError("provider went away")

    monkeypatch.setattr(FakeLLMProvider, "stream", broken)
    lines = stream(client)
    assert lines[-1] == {"type": "error", "code": "LLM_FAILED", "retryable": True}
    assert "provider went away" not in str(lines)


def test_invalid_body_gets_the_error_envelope(client: TestClient) -> None:
    body = skeleton_body(email="a@example.com")
    response = client.post(SKELETON_PATH, content=body, headers=signed(SKELETON_PATH, body))
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "a@example.com" not in response.text


def test_oversized_body_is_refused_before_it_is_read_whole(client: TestClient) -> None:
    body = b"x" * (MAX_BODY_BYTES + 1)
    assert client.post(SKELETON_PATH, content=body, headers=signed(SKELETON_PATH, body)).status_code == 413


@pytest.mark.parametrize(
    "path",
    [
        "transcribe",
        "duo/open",
        "duo/turn",
        "group/next",
        "evaluate",
        "repair",
        "topic/check",
        "media/playback",
    ],
)
def test_unbuilt_paths_refuse_honestly(client: TestClient, path: str) -> None:
    full = f"/internal/v1/{path}"
    response = client.post(full, content=b"{}", headers=signed(full, b"{}"))
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "MODE_DISABLED"


def test_unknown_signed_path_is_404(client: TestClient) -> None:
    assert client.post("/nope", content=b"", headers=signed("/nope", b"")).status_code == 404


async def test_fake_providers_follow_their_interfaces() -> None:
    llm = await FakeLLMProvider("ci").generate(
        LLMRequest(slot="judge", system="", user="a b", max_output_tokens=10)
    )
    assert llm.input_tokens == 2
    transcript = await FakeSTTProvider("ci").transcribe(
        STTRequest(audio=b"x", mime="audio/webm", language="hi")
    )
    assert transcript.language == "hi"
    audio = await FakeTTSProvider("ci").synthesize(
        TTSRequest(text="hello", voice="fake-voice", language="en")
    )
    assert audio.data[:4] == b"RIFF"
    assert audio.duration_ms == 300


@pytest.mark.parametrize("provider", [FakeLLMProvider, FakeSTTProvider, FakeTTSProvider])
def test_each_fake_refuses_production(provider: type) -> None:
    with pytest.raises(RuntimeError, match="test double"):
        provider("production")
