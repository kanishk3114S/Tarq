"""Strips environment variables belonging to Node services before anything loads (SEC-06, ADR-0032)."""

import os
import re
from collections.abc import MutableMapping

_FOR_NODE_ONLY = re.compile(
    r"^(MONGODB_URI|REDIS_URL|REDIS_CACHE_URL|JWT_ACCESS_SECRET|OTP_PEPPER|USER_REF_SECRET|"
    r"MEDIA_TOKEN_SECRET|JOB_PAYLOAD_KEY|EMAIL_|OBJECT_STORAGE_|OPEN_MODES|WEB_ORIGIN|API_ORIGIN)"
)


def filter_ai_env(env: MutableMapping[str, str] | None = None) -> list[str]:
    """Remove Node-only secrets from the environment mapping."""
    target = os.environ if env is None else env
    removed = [key for key in list(target) if _FOR_NODE_ONLY.search(key)]
    for key in removed:
        del target[key]
    return removed
