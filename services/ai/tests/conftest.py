import json
import os
import shutil
import subprocess
import time
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.paths import CONTRACTS_DIR
from app.core.signature import sign
from app.main import create_app

KEY = "current-test-key-0123456789abcdef-0123"
PREVIOUS = "previous-test-key-0123456789abcdef-012"
REQUEST_ID = "req_0123456789abcdef"
VALID_ENV = {
    "APP_ENV": "ci",
    "PORT": "8000",
    "LOG_LEVEL": "info",
    "RELEASE": "test",
    "HMAC_KEY": KEY,
    "HMAC_KEY_PREVIOUS": PREVIOUS,
    # Nobody listens there, so a test can never touch a database of the person at this computer.
    "CHECKPOINT_MONGODB_URI": "mongodb://127.0.0.1:1/tarq_checkpoints",
    "CHECKPOINT_TTL_SECONDS": "604800",
    "PROVIDER_CONFIG_PATH": "config/providers.json",
}
SKELETON_PATH = "/internal/v1/skeleton/stream"


def make_settings(**changes: Any) -> Settings:
    values = {key.lower(): value for key, value in VALID_ENV.items()}
    return Settings(**{**values, **changes})


@pytest.fixture
def paid(monkeypatch: pytest.MonkeyPatch) -> None:
    """The owner has allowed providers that cost money. The network is still scripted."""
    monkeypatch.setattr("app.providers.registry.paid_allowed", lambda: True)


@pytest.fixture(scope="session")
def mongo_uri() -> Iterator[str]:
    """A real MongoDB. CI names one; anywhere else this starts one for the time of the tests."""
    if uri := os.environ.get("TEST_MONGODB_URI"):
        yield uri
        return
    script = CONTRACTS_DIR.parents[1] / "infra" / "scripts" / "test-mongo.mjs"
    command = [shutil.which("node") or "node", str(script)]
    with subprocess.Popen(  # noqa: S603
        command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as process:
        assert process.stdout is not None
        yield process.stdout.readline().strip()


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app(make_settings()), raise_server_exceptions=False) as test_client:
        yield test_client


def signed(
    path: str, body: bytes, *, key: str = KEY, method: str = "POST", age_ms: int = 0
) -> dict[str, str]:
    timestamp = str(time.time_ns() // 1_000_000 - age_ms)
    return {
        "content-type": "application/json",
        "x-request-id": REQUEST_ID,
        "x-tarq-timestamp": timestamp,
        "x-tarq-signature": sign(key.encode(), method, path, timestamp, body),
    }


def skeleton_body(**changes: Any) -> bytes:
    body = {
        "job_id": "skj_" + "a1" * 16,
        "user_ref": "usr_" + "0f" * 32,
        "pace": "normal",
        "resume_from_index": 0,
    }
    return json.dumps({**body, **changes}).encode()


def fixtures() -> list[tuple[str, bool, str, Any]]:
    rows = []
    for path in sorted((CONTRACTS_DIR / "fixtures").glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for expected in ("valid", "invalid"):
            rows += [
                (data["schema"], expected == "valid", item["name"], item["payload"])
                for item in data[expected]
            ]
    return rows
