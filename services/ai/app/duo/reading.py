"""Reads a structured answer while it is still being written, so a sentence can be shown early (GRAPH-01)."""

import json
from typing import Any


class ReplyReader:
    """Feed it text. It returns each finished item of the top-level ``reply`` list."""

    def __init__(self) -> None:
        self.text = ""
        self._at = 0
        self._depth = 0
        self._string_from: int | None = None
        self._escaped = False
        self._key: str | None = None
        self._in_reply = False

    def feed(self, chunk: str) -> list[str]:
        self.text += chunk
        found: list[str] = []
        while self._at < len(self.text):
            character = self.text[self._at]
            if self._string_from is not None:
                self._inside_string(character, found)
            elif character == '"':
                self._string_from = self._at
            elif character in "{[":
                self._depth += 1
                self._in_reply = self._in_reply or (
                    character == "[" and self._depth == 2 and self._key == "reply"
                )
            elif character in "}]":
                self._depth -= 1
                if self._depth < 2:
                    self._in_reply = False
            self._at += 1
        return found

    def _inside_string(self, character: str, found: list[str]) -> None:
        if self._escaped:
            self._escaped = False
        elif character == "\\":
            self._escaped = True
        elif character == '"' and self._string_from is not None:
            raw = self.text[self._string_from : self._at + 1]
            self._string_from = None
            try:
                value = json.loads(raw, strict=False)
            except ValueError:
                return
            if self._depth == 1:
                # A value never decides anything here: only the key right before a list does.
                self._key = value
            elif self._in_reply and self._depth == 2:
                found.append(value)

    def value(self) -> dict[str, Any]:
        """Everything that was written, or nothing when it is not a JSON object."""
        try:
            value = json.loads(self.text)
        except ValueError:
            return {}
        return value if isinstance(value, dict) else {}
