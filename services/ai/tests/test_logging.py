import json
import logging

import pytest

from app.core.logging import JsonFormatter, redact, request_id_var

PRIVATE = {
    "password": "hunter2hunter2",
    "otp": "482913",
    "access_token": "tok-abcdef",
    "Authorization": "Bearer abc.def",
    "Set-Cookie": "sid=9f9f",
    "transcript": "my private argument",
    "signed_url": "https://bucket/x?sig=1",
    "email": "person@example.com",
    "ip": "203.0.113.77",
    "text": "spoken words",
}


def test_private_keys_are_hidden_at_any_depth() -> None:
    line = json.dumps(redact({"outer": [{"inner": PRIVATE}], **PRIVATE}))
    for value in PRIVATE.values():
        assert value not in line


@pytest.mark.parametrize(
    ("text", "leak"),
    [
        ("sent to person@example.com", "person@example.com"),
        ("header Bearer abc.def-ghi", "abc.def-ghi"),
        ("mongodb://root:hunter2@db/x", "hunter2"),  # secret-scan: test value
        ("GET https://bucket.example/a?X-Amz-Signature=deadbeef", "deadbeef"),
        ("from 203.0.113.77", "113.77"),
        ("jwt eyJhbGciOi.eyJzdWIi.c2lnbmF0", "c2lnbmF0"),
    ],
)
def test_private_text_inside_messages_is_hidden(text: str, leak: str) -> None:
    assert leak not in str(redact(text))


def test_useful_fields_survive() -> None:
    fields = {"debate_id": "deb_1", "duration_ms": 12, "outcome": "ok", "input_tokens": 40}
    assert redact(fields) == fields


def test_line_has_the_required_fields_and_a_clean_error() -> None:
    token = request_id_var.set("req_0123456789abcdef")
    try:
        raise ValueError("bad login for person@example.com")
    except ValueError as error:
        record = logging.LogRecord(
            "tarq", logging.ERROR, "", 0, "provider.call", (), (ValueError, error, None)
        )
        record.fields = {"duration_ms": 5, "outcome": "error"}
        line = json.loads(JsonFormatter("test").format(record))
    finally:
        request_id_var.reset(token)
    assert line["event"] == "provider.call"
    assert line["request_id"] == "req_0123456789abcdef"
    assert {"time", "level", "service", "duration_ms", "outcome"} <= set(line)
    assert "person@example.com" not in json.dumps(line)
