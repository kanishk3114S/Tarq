"""Tests for tts.provider = 'none' and production startup checks (PRD 42, TTS-01, 60.2)."""

import asyncio
import json

import pytest

from app.core.config import ConfigError
from app.core.paths import PRODUCT_CONFIG_DIR
from app.duo.speech import Speaker
from app.graphs import group_speaker as turns
from app.providers.base import ProviderError, TTSRequest
from app.providers.llm.fake import FakeLLMProvider
from app.providers.registry import build_providers
from app.providers.tts.none import NoneTTSProvider
from tests.conftest import make_settings
from tests.test_duo import ask as duo_ask
from tests.test_duo import named
from tests.test_duo import play as duo_play
from tests.test_group import ask as group_ask
from tests.test_group import play as group_play


def test_production_starts_with_free_groq_and_refuses_stand_ins() -> None:
    prod_groq = make_settings(
        app_env="production",
        checkpoint_mongodb_uri="mongodb+srv://user:pass@cluster.example/tarq_checkpoints",
        provider_config_path=PRODUCT_CONFIG_DIR / "providers.groq.json",
        allow_live_providers=True,
        llm_primary_api_key="not-a-real-key",
    )
    providers = build_providers(prod_groq)
    assert isinstance(providers.tts, NoneTTSProvider)
    assert providers.tts.capabilities.voices == ()

    prod_fake = make_settings(
        app_env="production",
        checkpoint_mongodb_uri="mongodb+srv://user:pass@cluster.example/tarq_checkpoints",
        provider_config_path=PRODUCT_CONFIG_DIR / "providers.json",
    )
    with pytest.raises(ConfigError, match="test double"):
        build_providers(prod_fake)


def test_none_tts_refuses_voices_configured(tmp_path, monkeypatch) -> None:
    fake_dir = tmp_path / "config"
    fake_dir.mkdir()
    (fake_dir / "voices.json").write_text(
        json.dumps({"version": 1, "voices": [{"key": "v1", "label": "Voice 1"}]}),
        encoding="utf-8",
    )
    monkeypatch.setattr("app.providers.registry.PRODUCT_CONFIG_DIR", fake_dir)
    settings = make_settings(
        app_env="production",
        checkpoint_mongodb_uri="mongodb+srv://user:pass@cluster.example/tarq_checkpoints",
        provider_config_path=PRODUCT_CONFIG_DIR / "providers.groq.json",
        allow_live_providers=True,
        llm_primary_api_key="not-a-real-key",
    )
    with pytest.raises(ConfigError, match=r"voices\.json"):
        build_providers(settings)


async def test_none_tts_raises_unavailable_and_speaker_degrades_gracefully() -> None:
    tts = NoneTTSProvider([])
    with pytest.raises(ProviderError, match="none: unavailable"):
        await tts.synthesize(TTSRequest(text="Hello there friend.", voice="v1", language="en"))

    events: list[dict] = []
    speaker = Speaker(tts=tts, emit=events.append, voice="v1", speed=1.0, language="en")
    speaker.say(0, "This is a long enough sentence to trigger speech.")
    done = asyncio.Event()
    done.set()
    await speaker.play(done)
    assert events == [{"type": "audio.unavailable"}]
    assert speaker.usage("none", "none")["cost_usd"] == 0.0


async def test_duo_and_group_work_with_none_tts_even_when_voice_requested() -> None:
    llm = FakeLLMProvider("ci")
    none_tts = NoneTTSProvider([])

    duo_lines = await duo_play(llm, duo_ask(voice={"id": "fake-voice", "speed": 1.0}), tts=none_tts)
    assert named(duo_lines, "reply.sentence")
    assert named(duo_lines, "audio.unavailable")
    assert named(duo_lines, "done")

    group_lines = await group_play(
        llm,
        group_ask(
            {"type": "open"},
            turns.new_state(4),
            voices={"agent_a": "fake-voice", "agent_b": "fake-voice", "speed": 1},
        ),
        tts=none_tts,
    )
    assert named(group_lines, "reply.done")
    assert named(group_lines, "done")
