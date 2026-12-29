"""The signed paths of speech, evaluation and live debates, from the first byte to the last line."""

import json

import pytest

from app.core.contracts import contract_issues
from app.providers.llm.fake import FakeLLMProvider
from tests.conftest import signed
from tests.test_duo import TURN, ask, opening
from tests.test_evaluation import ask as evaluation


def call(client, path, body):
    data = json.dumps(body).encode()
    return client.post(path, content=data, headers=signed(path, data))


def lines(response):
    return [json.loads(line) for line in response.text.splitlines()]


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setattr("app.duo.memory.WAIT_MS", 50)


@pytest.mark.parametrize(
    "path", ["transcribe", "media/playback", "evaluate", "repair", "fairness", "duo/open", "duo/turn"]
)
def test_a_body_off_its_contract_is_refused(client, path):
    full = f"/internal/v1/{path}"
    response = call(client, full, {"user_text": "my private argument"})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "private" not in response.text
    assert client.post(full, content=b"nope", headers=signed(full, b"nope")).status_code == 400
    assert client.post(full, content=b"{}").status_code in (401, 403)


def test_an_evaluation_reports_its_real_stages(client):
    response = call(client, "/internal/v1/evaluate", evaluation())
    found = lines(response)
    assert [line["stage"] for line in found if line["type"] == "stage"] == [
        "reading",
        "checking_evidence",
        "scoring",
        "writing_feedback",
    ]
    assert found[-1]["result"]["status"] == "scored"
    assert "turn_tags" not in found[-1]["result"]
    assert all(contract_issues("ndjson-evaluate", line) == [] for line in found)


def test_a_duo_evaluation_tags_each_turn(client):
    turns = [
        {"id": "A1", "participant": "context", "text": "Why should homework stay?"},
        {"id": "U1", "participant": "user", "text": evaluation()["turns"][0]["text"]},
        {"id": "A2", "participant": "context", "text": "What about rest?"},
        {"id": "U2", "participant": "user", "text": TURN},
    ]
    result = lines(call(client, "/internal/v1/evaluate", {**evaluation(), "mode": "duo", "turns": turns}))[-1]
    assert result["type"] == "result", result
    assert contract_issues("evaluation-result", result["result"]) == []
    assert [tag["turn_id"] for tag in result["result"]["turn_tags"]] == ["U1", "U2"]


def test_a_crash_after_the_first_byte_is_a_line(client, monkeypatch):
    async def broken(self, request, notify=None):
        raise ValueError("private words")

    monkeypatch.setattr("app.graphs.evaluation.Evaluator.run", broken)
    response = call(client, "/internal/v1/evaluate", evaluation())
    assert lines(response) == [{"type": "error", "code": "EVALUATION_FAILED", "retryable": True}]


def test_the_opponent_opens_and_answers(client):
    for path, body in (("open", opening()), ("turn", ask())):
        found = lines(call(client, f"/internal/v1/duo/{path}", body))
        assert found[-1] == {"type": "done"}
        assert all(contract_issues("ndjson-duo", line) == [] for line in found)


def test_an_unknown_failure_of_the_opponent_is_a_line(client, monkeypatch):
    async def broken(self, request):
        raise ValueError("private words")
        yield

    monkeypatch.setattr(FakeLLMProvider, "stream", broken)
    response = call(client, "/internal/v1/duo/turn", ask())
    assert lines(response)[-1] == {"type": "error", "code": "LLM_FAILED", "retryable": True}
    assert "private" not in response.text


def test_forgetting_a_debate_says_when_it_could_not(client):
    path = "/internal/v1/threads/dbt_" + "e" * 32
    response = client.delete(path, headers=signed(path, b"", method="DELETE"))
    assert response.status_code == 503
    assert response.json()["error"]["retryable"] is True
