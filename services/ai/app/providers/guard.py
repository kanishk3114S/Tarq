"""Stops test doubles from ever answering a real person (PRD 60.2)."""

from app.core.config import AppEnv, ConfigError


def refuse_in_production(app_env: AppEnv, provider: str) -> None:
    if app_env == "production":
        raise ConfigError([f"{provider} is a test double and cannot run when APP_ENV is production"])
