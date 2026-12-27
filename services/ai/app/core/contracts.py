"""Validation against the shared JSON Schemas (D-21)."""

import json
from functools import cache
from typing import Any

from jsonschema import Draft202012Validator

from app.core.paths import CONTRACTS_DIR


@cache
def contract_schema(name: str) -> dict[str, Any]:
    """The JSON Schema itself, for a model that must answer in this shape."""
    path = CONTRACTS_DIR / "schemas" / f"{name}.schema.json"
    schema: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return schema


@cache
def _validator(name: str) -> Draft202012Validator:
    schema = contract_schema(name)
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def contract_issues(name: str, value: Any) -> list[dict[str, str]]:  # noqa: ANN401
    """List what is wrong with ``value``. Issues name fields and rules, never the rejected value."""
    return [
        {"field": ".".join(str(part) for part in error.absolute_path), "issue": str(error.validator)}
        for error in _validator(name).iter_errors(value)
    ][:50]


@cache
def error_status() -> dict[str, int]:
    """Appendix E codes and their HTTP status."""
    path = CONTRACTS_DIR / "schemas" / "error-codes.json"
    codes: dict[str, int] = json.loads(path.read_text(encoding="utf-8"))
    return codes
