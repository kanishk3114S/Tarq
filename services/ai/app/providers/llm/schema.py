"""Turns a contract into the part of JSON Schema that structured output accepts."""

from typing import Any

# The provider refuses these. The full contract is checked again when the answer arrives.
_DROPPED = {
    "$schema", "$id", "title", "minLength", "maxLength", "pattern", "maxItems", "maximum", "minimum",
    "allOf", "if", "then", "else", "not", "oneOf", "uniqueItems",
}  # fmt: skip


def provider_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Copy a schema without unsupported rules. Small integer ranges become lists of allowed values."""
    result: dict[str, Any] = {}
    for key, value in schema.items():
        if key in _DROPPED or (key == "minItems" and value > 1):
            continue
        if key == "properties":
            result[key] = {name: provider_schema(item) for name, item in value.items()}
        elif key in ("items", "additionalProperties") and isinstance(value, dict):
            result[key] = provider_schema(value)
        elif key == "anyOf":
            result[key] = [provider_schema(item) for item in value]
        else:
            result[key] = value
    if schema.get("type") == "integer" and "minimum" in schema and "maximum" in schema:
        result["enum"] = list(range(schema["minimum"], schema["maximum"] + 1))
    return result


def strict_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """For strict mode: every field is required, one value is a list of one, "or null" is a choice."""
    return _strict(provider_schema(schema))


def _strict(schema: dict[str, Any]) -> dict[str, Any]:
    result = dict(schema)
    if "const" in result:
        value = result.pop("const")
        result.update(type="integer" if isinstance(value, int) else "string", enum=[value])
    if "enum" in result and "type" not in result:
        result["type"] = "string"
    if isinstance(kinds := result.get("type"), list):
        return {"anyOf": [{**result, "type": kind} for kind in kinds]}
    if "properties" in result:
        result["properties"] = {name: _strict(item) for name, item in result["properties"].items()}
        result["required"] = list(result["properties"])
        result["additionalProperties"] = False
    if "items" in result:
        result["items"] = _strict(result["items"])
    if "anyOf" in result:
        result["anyOf"] = [_strict(item) for item in result["anyOf"]]
    return result
