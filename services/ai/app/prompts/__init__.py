"""Versioned prompt files (PROMPT-01). Variables are written ``$name``, and a missing one is an error."""

import json
from functools import cache
from pathlib import Path
from string import Template
from typing import Any

FOLDER = Path(__file__).parent


@cache
def _read(name: str) -> str:
    return (FOLDER / name).read_text(encoding="utf-8")


def render(name: str, **values: str) -> str:
    """Fill in a prompt file, for example ``judge/assess.v1.md``."""
    return Template(_read(name)).substitute(values).strip()


def fill(text: str, **values: str) -> str:
    return Template(text).substitute(values)


@cache
def data(name: str) -> dict[str, Any]:
    """Read a wording or anchor file."""
    value: dict[str, Any] = json.loads(_read(name))
    return value
