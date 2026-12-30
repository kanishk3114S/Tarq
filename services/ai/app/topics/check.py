"""Classifies a topic that somebody wrote and turns it into a neutral proposition (TOPIC-07, TOPIC-08)."""

import json
import logging
from collections.abc import Mapping
from typing import Any

from app.core.contracts import contract_issues, contract_schema
from app.core.errors import AppError
from app.core.logging import log_event
from app.evaluation.safety import needs_help
from app.evaluation.wording import TEMPLATE
from app.prompts import data, render
from app.providers.base import LLMProvider, LLMRequest, ProviderError

SLOT = "classifier"
CONTRACT = "topic-check-output"
MAX_TRIES = 2


def refused(reason: str) -> dict[str, Any]:
    return {"schema_version": 1, "result": "reject", "proposition": None, "category": None, "reason": reason}


async def check_topic(
    text: str, language: str, llm: LLMProvider, options: Mapping[str, Any]
) -> dict[str, Any]:
    """Return a document that matches ``topic-check-output``. A malformed answer is asked for once more."""
    if needs_help(text):
        return refused("self_harm")
    request = LLMRequest(
        slot=SLOT,
        system=render(
            "classifier/topic_check.v1.md", language_name=data(TEMPLATE)["language_names"][language]
        ),
        user=json.dumps({"text": text, "language": language}, ensure_ascii=False),
        max_output_tokens=options["max_output_tokens"],
        temperature=options["temperature"],
        json_schema=contract_schema(CONTRACT),
    )
    for attempt in range(MAX_TRIES):
        try:
            answer = await llm.generate(request)
        except ProviderError as error:
            log_event("topic.check_failed", level=logging.WARNING, kind=error.kind, outcome="error")
            if error.kind == "malformed" and attempt + 1 < MAX_TRIES:
                continue
            raise AppError("LLM_FAILED", "The topic could not be checked.", retryable=True) from None
        try:
            value: dict[str, Any] = json.loads(answer.text)
        except ValueError:
            continue
        issues = contract_issues(CONTRACT, value)
        if not issues:
            return value
        log_event("model.malformed", level=logging.WARNING, slot=SLOT, issues=issues[:5], outcome="malformed")
    raise AppError("LLM_FAILED", "The topic could not be checked.", retryable=True)
