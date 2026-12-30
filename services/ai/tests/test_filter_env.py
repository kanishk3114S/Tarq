"""Tests for AI environment secret filtering (SEC-06, ADR-0032)."""

from app.core.filter_env import filter_ai_env


def test_filter_ai_env_removes_node_secrets_and_keeps_ai_vars() -> None:
    env = {
        "PATH": "/usr/bin",
        "VERCEL_ENV": "production",
        "PORT": "8080",
        "HMAC_KEY": "k",
        "LLM_PRIMARY_API_KEY": "g",
        "CHECKPOINT_MONGODB_URI": "mongodb+srv://ckpt",
        "MONGODB_URI": "mongodb+srv://main",
        "REDIS_URL": "rediss://q",
        "REDIS_CACHE_URL": "rediss://c",
        "JWT_ACCESS_SECRET": "j",
        "OTP_PEPPER": "o",
        "USER_REF_SECRET": "u",
        "MEDIA_TOKEN_SECRET": "m",
        "JOB_PAYLOAD_KEY": "p",
        "EMAIL_SMTP_URL": "smtps://mail",
        "OBJECT_STORAGE_SECRET_KEY": "s3",
        "OPEN_MODES": "solo",
    }
    removed = filter_ai_env(env)
    assert "MONGODB_URI" in removed
    assert "JWT_ACCESS_SECRET" in removed
    assert "OBJECT_STORAGE_SECRET_KEY" in removed
    assert "REDIS_URL" not in env
    assert "OPEN_MODES" not in env
    assert env["PATH"] == "/usr/bin"
    assert env["PORT"] == "8080"
    assert env["HMAC_KEY"] == "k"
    assert env["LLM_PRIMARY_API_KEY"] == "g"
    assert env["CHECKPOINT_MONGODB_URI"] == "mongodb+srv://ckpt"
