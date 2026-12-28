"""Builds an evaluator for the command line. It needs no service secrets, only the provider configuration."""

import os
from pathlib import Path
from typing import Any

import httpx

from app.core.config import Settings
from app.core.paths import PRODUCT_CONFIG_DIR
from app.core.product_config import load_checked, load_rubrics
from app.graphs.evaluation import Evaluator
from app.providers.registry import Providers, build_providers

# The tools never open a port, so the values only a running service needs are filled in here.
_UNUSED = {
    "app_env": "local",
    "port": 8000,
    "log_level": "warning",
    "release": "evals",
    "hmac_key": "unused-by-the-command-line-tools-000000",
    "checkpoint_mongodb_uri": "mongodb://127.0.0.1/unused",
    "checkpoint_ttl_seconds": 604800,
}
_READ = (
    "allow_live_providers",
    "llm_primary_api_key",
    "llm_fallback_api_key",
    "stt_primary_api_key",
    "stt_fallback_api_key",
    "tts_primary_api_key",
)


def tool_settings(providers: Path = Path("config/providers.json")) -> Settings:
    """Provider keys and the live switch come from the environment. Everything else is fixed."""
    given = {name: os.environ[name.upper()] for name in _READ if os.environ.get(name.upper())}
    values: dict[str, Any] = {**_UNUSED, "provider_config_path": providers, **given}
    return Settings(**values)


def build_evaluator(
    settings: Settings, *, transport: httpx.AsyncBaseTransport | None = None
) -> tuple[Evaluator, Providers]:
    providers = build_providers(settings, transport=transport)
    limits = load_checked(PRODUCT_CONFIG_DIR / "limits.json", "config/limits")
    return Evaluator(providers.llm, providers.slots, load_rubrics(), limits), providers


def is_stand_in(providers: Providers) -> bool:
    return any(providers.slots[slot]["provider"] == "fake" for slot in ("judge", "report_writer"))
