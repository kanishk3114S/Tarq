"""Maps configuration to providers. Code asks for a slot, never for a vendor (PRD 42.1)."""

from dataclasses import dataclass
from typing import Any

from app.core.config import ConfigError, Settings
from app.core.product_config import load_checked
from app.providers.base import LLMProvider, STTProvider, TTSProvider
from app.providers.llm.fake import FakeLLMProvider
from app.providers.stt.fake import FakeSTTProvider
from app.providers.tts.fake import FakeTTSProvider


@dataclass(frozen=True, slots=True)
class Providers:
    llm: dict[str, LLMProvider]
    stt: STTProvider
    tts: TTSProvider


def _check_available(name: str, use: str, settings: Settings) -> None:
    if name == "fake":
        return
    if not settings.allow_live_providers:
        raise ConfigError([f"{use} uses the live provider '{name}', but ALLOW_LIVE_PROVIDERS is false"])
    raise ConfigError([f"{use} names the provider '{name}', which has no adapter yet (Phase 0B)"])


def build_providers(settings: Settings) -> Providers:
    """Build every provider, or refuse to start."""
    config: dict[str, Any] = load_checked(settings.provider_config_file, "config/providers")
    for slot, options in config["slots"].items():
        _check_available(options["provider"], f"slot '{slot}'", settings)
    for kind in ("stt", "tts"):
        _check_available(config[kind]["provider"], kind, settings)
    fake_llm = FakeLLMProvider(settings.app_env)
    return Providers(
        llm=dict.fromkeys(config["slots"], fake_llm),
        stt=FakeSTTProvider(settings.app_env),
        tts=FakeTTSProvider(settings.app_env),
    )
