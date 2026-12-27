"""The same fixtures run in services/api/test/contracts.test.js."""

from typing import Any

import pytest
from pydantic import TypeAdapter, ValidationError

from app.api.models import SkeletonLine, SkeletonStreamRequest, TopicCheckRequest
from app.core.contracts import contract_issues, error_status
from tests.conftest import fixtures

MODELS: dict[str, TypeAdapter[Any]] = {
    "skeleton-stream-request": TypeAdapter(SkeletonStreamRequest),
    "ndjson-skeleton": TypeAdapter(SkeletonLine),
    "topic-check-internal-request": TypeAdapter(TopicCheckRequest),
}


@pytest.mark.parametrize(("schema", "valid", "name", "payload"), fixtures())
def test_schema_agrees_with_fixture(schema: str, valid: bool, name: str, payload: Any) -> None:
    assert (contract_issues(schema, payload) == []) is valid, name


@pytest.mark.parametrize(
    ("schema", "valid", "name", "payload"), [row for row in fixtures() if row[0] in MODELS]
)
def test_pydantic_agrees_with_fixture(schema: str, valid: bool, name: str, payload: Any) -> None:
    try:
        MODELS[schema].validate_python(payload)
        accepted = True
    except ValidationError:
        accepted = False
    assert accepted is valid, name


def test_every_model_has_both_kinds_of_fixture() -> None:
    seen = {(schema, valid) for schema, valid, _, _ in fixtures()}
    assert {(schema, valid) for schema in MODELS for valid in (True, False)} <= seen


def test_issues_never_contain_the_rejected_value() -> None:
    issues = contract_issues("skeleton-create-request", {"pace": "my secret argument"})
    assert "my secret argument" not in str(issues)


def test_error_codes_are_loaded() -> None:
    assert error_status()["IDEMPOTENCY_MISMATCH"] == 422
