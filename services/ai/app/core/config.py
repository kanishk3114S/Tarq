"""Environment checks. The service lists every problem at once and refuses to start (PRD 58.2)."""

import os
import re
from pathlib import Path
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, ValidationError, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.paths import ROOT

AppEnv = Literal["local", "ci", "staging", "production"]


_PRIVATE = re.compile(
    r"^[^.]+$|\.(internal|local|localhost)$|^(127|10)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\."
)


def _is_encrypted_or_private(uri: str) -> bool:
    """The same rule as in services/api/src/platform/config.js."""
    parts = urlsplit(uri)
    encrypted = parts.scheme == "mongodb+srv" or bool(re.search(r"(^|&)(tls|ssl)=true(&|$)", parts.query))
    return encrypted or bool(_PRIVATE.search(parts.hostname or ""))


# Each of these alone makes langgraph send whole traces, and a trace holds what the person said (ADR-0024).
_TRACING = ("LANGSMITH_TRACING", "LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING", "LANGCHAIN_TRACING_V2")


class ConfigError(RuntimeError):
    """The environment or product configuration cannot be used. Never contains a value."""

    def __init__(self, problems: list[str]) -> None:
        self.problems = problems
        super().__init__(
            "Configuration is not valid:\n" + "\n".join(f"  - {problem}" for problem in problems)
        )


class Settings(BaseSettings):
    """Every variable the ai service reads."""

    model_config = SettingsConfigDict(
        env_ignore_empty=True, extra="ignore", frozen=True, hide_input_in_errors=True
    )

    app_env: AppEnv
    port: int = Field(ge=1, le=65535)
    log_level: Literal["critical", "error", "warning", "info", "debug"]
    release: str = Field(min_length=1)
    hmac_key: SecretStr
    hmac_key_previous: SecretStr | None = None
    checkpoint_mongodb_uri: SecretStr
    checkpoint_ttl_seconds: int = Field(ge=60)
    provider_config_path: Path
    llm_primary_api_key: SecretStr | None = None
    llm_fallback_api_key: SecretStr | None = None
    stt_primary_api_key: SecretStr | None = None
    stt_fallback_api_key: SecretStr | None = None
    tts_primary_api_key: SecretStr | None = None
    langsmith_tracing: bool = False
    langsmith_api_key: SecretStr | None = None
    langsmith_project: str | None = None
    allow_live_providers: bool = False
    llm_fake_delay_ms: int = Field(default=0, ge=0, le=1000)
    bind_host: str = "127.0.0.1"

    @field_validator("hmac_key", "hmac_key_previous")
    @classmethod
    def _long_enough(cls, value: SecretStr | None) -> SecretStr | None:
        if value is not None and len(value.get_secret_value()) < 32:
            raise ValueError("must be at least 32 characters")
        return value

    @field_validator("checkpoint_mongodb_uri")
    @classmethod
    def _mongodb(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().startswith(("mongodb://", "mongodb+srv://")):
            raise ValueError("must be a mongodb:// or mongodb+srv:// address")
        return value

    @model_validator(mode="after")
    def _memory_is_encrypted(self) -> Self:
        """Once deployed, what was said in a debate never crosses the internet readable."""
        uri = self.checkpoint_mongodb_uri.get_secret_value()
        if self.app_env in ("staging", "production") and not _is_encrypted_or_private(uri):
            raise ValueError("CHECKPOINT_MONGODB_URI must be encrypted (TLS) in staging and production")
        return self

    @model_validator(mode="after")
    def _real_people_are_not_traced(self) -> Self:
        """PRD 53.7: full text never leaves production, and nothing here can leave the text out."""
        switched_on = any(os.environ.get(name, "").strip().lower() == "true" for name in _TRACING)
        if self.app_env == "production" and (self.langsmith_tracing or switched_on):
            raise ValueError("LANGSMITH_TRACING must be off in production: a trace holds what people said")
        return self

    @model_validator(mode="after")
    def _tracing_is_complete(self) -> Self:
        if self.langsmith_tracing and self.langsmith_api_key is None:
            raise ValueError("LANGSMITH_API_KEY is required when LANGSMITH_TRACING is true")
        return self

    @property
    def hmac_keys(self) -> tuple[bytes, ...]:
        """Accepted signing keys, current first. The previous one allows rotation without downtime."""
        keys = (self.hmac_key, self.hmac_key_previous)
        return tuple(key.get_secret_value().encode() for key in keys if key is not None)

    @property
    def provider_config_file(self) -> Path:
        return (
            self.provider_config_path
            if self.provider_config_path.is_absolute()
            else ROOT / self.provider_config_path
        )


def load_settings() -> Settings:
    """Read the environment, or raise one error that names every problem."""
    try:
        return Settings()
    except ValidationError as error:
        problems = []
        for item in error.errors(include_input=False, include_url=False):
            name = "_".join(str(part) for part in item["loc"]).upper()
            text = "is missing" if item["type"] == "missing" else item["msg"].removeprefix("Value error, ")
            problems.append(f"{name} {text}".strip())
        raise ConfigError(problems) from None
