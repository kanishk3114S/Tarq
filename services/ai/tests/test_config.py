import json
from pathlib import Path
from typing import Any

import pytest

from app.core.config import ConfigError, load_settings
from app.core.paths import PRODUCT_CONFIG_DIR
from app.core.product_config import load_rubrics
from app.main import create_app, main
from app.providers.registry import build_providers
from tests.conftest import KEY, VALID_ENV, make_settings


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    for name, value in VALID_ENV.items():
        monkeypatch.setenv(name, value)
    return monkeypatch


def test_valid_environment_loads(env: pytest.MonkeyPatch) -> None:
    settings = load_settings()
    assert settings.allow_live_providers is False
    assert len(settings.hmac_keys) == 2


def test_every_problem_is_listed_at_once_without_values(env: pytest.MonkeyPatch) -> None:
    env.delenv("APP_ENV")
    env.setenv("PORT", "99999")
    env.setenv("HMAC_KEY", "too-short-secret")
    env.setenv("CHECKPOINT_MONGODB_URI", "postgres://user:hunter2@db")
    with pytest.raises(ConfigError) as caught:
        load_settings()
    text = str(caught.value)
    assert all(name in text for name in ("APP_ENV is missing", "PORT", "HMAC_KEY", "CHECKPOINT_MONGODB_URI"))
    assert "too-short-secret" not in text
    assert "hunter2" not in text


def test_tracing_needs_a_key(env: pytest.MonkeyPatch) -> None:
    env.setenv("LANGSMITH_TRACING", "true")
    with pytest.raises(ConfigError, match="LANGSMITH_API_KEY"):
        load_settings()


def test_secrets_are_hidden_when_printed() -> None:
    assert KEY not in repr(make_settings())


def _write_rubrics(directory: Path, change: Any) -> None:
    rubrics = json.loads((PRODUCT_CONFIG_DIR / "rubrics.json").read_text(encoding="utf-8"))
    change(rubrics)
    (directory / "rubrics.json").write_text(json.dumps(rubrics), encoding="utf-8")


@pytest.mark.parametrize("mode", ["solo", "duo", "group"])
@pytest.mark.parametrize("delta", [1, -1])
def test_weights_that_do_not_total_100_are_refused(tmp_path: Path, mode: str, delta: int) -> None:
    def change(rubrics: Any) -> None:
        rubrics["modes"][mode][0]["weight"] += delta

    _write_rubrics(tmp_path, change)
    with pytest.raises(ConfigError, match=f"{mode} weights total {100 + delta}"):
        load_rubrics(tmp_path)


def test_repeated_criterion_is_refused(tmp_path: Path) -> None:
    def change(rubrics: Any) -> None:
        rubrics["modes"]["solo"][1]["key"] = rubrics["modes"]["solo"][0]["key"]

    _write_rubrics(tmp_path, change)
    with pytest.raises(ConfigError, match="repeats a criterion"):
        load_rubrics(tmp_path)


def test_shipped_rubrics_are_valid() -> None:
    assert set(load_rubrics()["modes"]) == {"solo", "duo", "group"}


def test_fake_providers_refuse_production() -> None:
    with pytest.raises(ConfigError, match="test double"):
        create_app(make_settings(app_env="production"))


@pytest.mark.usefixtures("paid")
def test_live_provider_needs_the_flag_an_adapter_and_a_key(tmp_path: Path) -> None:
    config = json.loads((PRODUCT_CONFIG_DIR / "providers.json").read_text(encoding="utf-8"))
    config["slots"]["judge"]["provider"] = "somevendor"
    path = tmp_path / "providers.json"
    path.write_text(json.dumps(config), encoding="utf-8")
    with pytest.raises(ConfigError, match="ALLOW_LIVE_PROVIDERS is false"):
        build_providers(make_settings(provider_config_path=path))
    with pytest.raises(ConfigError, match="no adapter"):
        build_providers(make_settings(provider_config_path=path, allow_live_providers=True))
    config["slots"]["judge"]["provider"] = "anthropic"
    path.write_text(json.dumps(config), encoding="utf-8")
    with pytest.raises(ConfigError, match="API key is missing"):
        build_providers(make_settings(provider_config_path=path, allow_live_providers=True))


def test_process_exits_with_a_clear_message(
    env: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    env.delenv("HMAC_KEY")
    with pytest.raises(SystemExit) as caught:
        main()
    assert caught.value.code == 1
    assert "HMAC_KEY is missing" in capsys.readouterr().err


def test_the_memory_never_crosses_the_internet_unencrypted() -> None:
    def uri(value: str, app_env: str = "staging") -> str:
        return make_settings(app_env=app_env, checkpoint_mongodb_uri=value).app_env

    for closed in (
        "mongodb+srv://db.example.com/t",
        "mongodb://db.example.com/t?tls=true",
        "mongodb://10.1.2.3/t",
    ):
        assert uri(closed) == "staging"
    for opened in ("mongodb://db.example.com/t", "mongodb://db.example.com/t?tls=false"):
        with pytest.raises(ValueError, match="must be encrypted"):
            uri(opened)
        assert uri(opened, "local") == "local"


@pytest.mark.parametrize("name", ["LANGSMITH_TRACING", "LANGCHAIN_TRACING_V2"])
def test_production_never_traces_what_people_say(monkeypatch: pytest.MonkeyPatch, name: str) -> None:
    production = {"app_env": "production", "checkpoint_mongodb_uri": "mongodb+srv://db.example.com/t"}
    assert make_settings(**production).app_env == "production"
    with pytest.raises(ValueError, match="must be off in production"):
        make_settings(**production, langsmith_tracing=True, langsmith_api_key="not-a-key")
    monkeypatch.setenv(name, "true")
    with pytest.raises(ValueError, match="must be off in production"):
        make_settings(**production)
    # Staging holds made-up debates only.
    staging = make_settings(app_env="staging", langsmith_tracing=True, langsmith_api_key="not-a-key")
    assert staging.app_env == "staging"
