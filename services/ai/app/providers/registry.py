"""Maps configuration to providers. Code asks for a slot, never for a vendor (PRD 42.1)."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx
from pydantic import SecretStr

from app.core.circuit_breaker import CircuitBreaker
from app.core.config import ConfigError, Settings
from app.core.paths import PRODUCT_CONFIG_DIR
from app.core.product_config import load_checked
from app.providers.base import LLMProvider, STTProvider, TTSProvider
from app.providers.http import ProviderHttp
from app.providers.llm.anthropic import AnthropicProvider
from app.providers.llm.fake import FakeLLMProvider
from app.providers.llm.fallback import FallbackLLMProvider
from app.providers.llm.groq import GroqProvider
from app.providers.stt.deepgram import DeepgramSTTProvider
from app.providers.stt.fake import FakeSTTProvider
from app.providers.stt.groq import GroqSTTProvider
from app.providers.stt.sarvam import SarvamSTTProvider
from app.providers.tts.fake import FakeTTSProvider
from app.providers.tts.none import NoneTTSProvider
from app.providers.tts.sarvam import SarvamTTSProvider

STT: dict[str, Callable[..., STTProvider]] = {
    "sarvam": SarvamSTTProvider,
    "deepgram": DeepgramSTTProvider,
    "groq": GroqSTTProvider,
}
TTS: dict[str, Callable[..., TTSProvider]] = {"sarvam": SarvamTTSProvider}
LLM = ("anthropic", "groq")
# Vendors that refuse a request instead of charging for it, while no payment card is on file.
FREE = ("groq",)


@dataclass(frozen=True, slots=True)
class Providers:
    llm: dict[str, LLMProvider]
    stt: STTProvider
    tts: TTSProvider
    slots: dict[str, dict[str, Any]]
    https: list[ProviderHttp] = field(default_factory=list, repr=False)

    async def close(self) -> None:
        for http in self.https:
            await http.close()


def paid_allowed() -> bool:
    """The owner's decision about money (Q-03)."""
    return bool(load_checked(PRODUCT_CONFIG_DIR / "budgets.json", "config/budgets")["paid_providers"])


def live_key(
    name: str, known: tuple[str, ...], use: str, key: SecretStr | None, settings: Settings
) -> SecretStr:
    """Every condition for spending money, checked before the port opens."""
    if not settings.allow_live_providers:
        raise ConfigError([f"{use} uses the live provider '{name}', but ALLOW_LIVE_PROVIDERS is false"])
    if name not in known:
        raise ConfigError([f"{use} names the provider '{name}', which has no adapter"])
    if name not in FREE and not paid_allowed():
        raise ConfigError(
            [f"{use} uses '{name}', which costs money, but config/budgets.json has paid_providers false"]
        )
    if key is None:
        raise ConfigError([f"{use} uses the live provider '{name}', but its API key is missing"])
    return key


def stt_key(name: str, settings: Settings) -> SecretStr | None:
    """One Groq key opens both its models and its speech recognition."""
    return settings.llm_primary_api_key if name == "groq" else settings.stt_primary_api_key


def build_providers(settings: Settings, *, transport: httpx.AsyncBaseTransport | None = None) -> Providers:
    """Build every provider, or refuse to start."""
    config: dict[str, Any] = load_checked(settings.provider_config_file, "config/providers")
    https: list[ProviderHttp] = []
    breakers: dict[str, CircuitBreaker] = {}

    def http(kind: str, options: dict[str, Any]) -> ProviderHttp:
        name = options["provider"]
        # One breaker per vendor and kind, shared by every slot that uses it.
        breaker = breakers.setdefault(f"{kind}.{name}", CircuitBreaker())
        client = ProviderHttp(
            name,
            timeout_s=options["timeout_ms"] / 1000,
            retries=options["retries"],
            transport=transport,
            breaker=breaker,
        )
        https.append(client)
        return client

    def llm(slot: str) -> LLMProvider:
        options = config["slots"][slot]
        if options["provider"] == "fake":
            return FakeLLMProvider(settings.app_env, delay_s=settings.llm_fake_delay_ms / 1000)
        key = live_key(options["provider"], LLM, f"slot '{slot}'", settings.llm_primary_api_key, settings)
        shared = {"api_key": key, "model": options["model"], "effort": options.get("effort", "low")}
        if options["provider"] == "groq":
            return GroqProvider(
                http("llm", options), tokens_per_minute=options.get("tokens_per_minute"), **shared
            )
        return AnthropicProvider(http("llm", options), **shared)

    slots: dict[str, LLMProvider] = {}
    for slot, options in config["slots"].items():
        slots[slot] = llm(slot)
        if (second := options["fallback_slot"]) is not None:
            if second not in config["slots"] or second == slot:
                raise ConfigError([f"slot '{slot}' names an unknown fallback slot"])
            slots[slot] = FallbackLLMProvider(slots[slot], llm(second))

    stt: STTProvider = (
        FakeSTTProvider(settings.app_env)
        if config["stt"]["provider"] == "fake"
        else _speech(STT, "stt", config["stt"], stt_key(config["stt"]["provider"], settings), settings, http)
    )
    tts: TTSProvider
    if config["tts"]["provider"] == "fake":
        tts = FakeTTSProvider(settings.app_env)
    elif config["tts"]["provider"] == "none":
        voices = load_checked(PRODUCT_CONFIG_DIR / "voices.json", "config/voices")["voices"]
        tts = NoneTTSProvider(voices)
    else:
        tts = _speech(TTS, "tts", config["tts"], settings.tts_primary_api_key, settings, http)
    return Providers(llm=slots, stt=stt, tts=tts, slots=config["slots"], https=https)


def _speech[T](
    known: dict[str, Callable[..., T]],
    kind: str,
    options: dict[str, Any],
    key: SecretStr | None,
    settings: Settings,
    http: Callable[[str, dict[str, Any]], ProviderHttp],
) -> T:
    name = options["provider"]
    checked = live_key(name, tuple(known), kind, key, settings)
    return known[name](http(kind, options), api_key=checked, model=options["model"])
