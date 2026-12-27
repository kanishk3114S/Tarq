"""JSON logs that cannot carry private values (OBS-02, SEC-07)."""

import json
import logging
import re
import sys
import traceback
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)

HIDDEN = "[redacted]"
MAX_DEPTH = 6

_HIDDEN_KEY = re.compile(
    r"password|passphrase|secret|otp|token$|authorization|cookie|transcript|signedurl|signature|apikey|hmac|email"
    r"|^(ip|ipaddress|remoteaddress|xforwardedfor)$|^(text|sentences|body|quote)$"
)
_CLEANERS = (
    (re.compile(r"\b(bearer|basic)\s+[\w.~+/=-]+", re.IGNORECASE), HIDDEN),
    (re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]+"), HIDDEN),
    (re.compile(r"://[^\s/@]+@"), f"://{HIDDEN}@"),
    (re.compile(r"(https?://[^\s?]+)\?\S+"), rf"\1?{HIDDEN}"),
    (re.compile(r"[\w.+%-]+@[\w-]+(\.[\w-]+)+"), HIDDEN),
    (re.compile(r"\b(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}\b"), r"\1.\2.x.x"),
)


def clean_text(text: str) -> str:
    for pattern, replacement in _CLEANERS:
        text = pattern.sub(replacement, text)
    return text


def redact(value: Any, depth: int = 0) -> Any:  # noqa: ANN401
    """Remove private values from anything about to be logged."""
    if isinstance(value, str):
        return clean_text(value)
    if value is None or isinstance(value, bool | int | float):
        return value
    if depth >= MAX_DEPTH:
        return "[truncated]"
    if isinstance(value, dict):
        return {
            str(key): HIDDEN
            if _HIDDEN_KEY.search(re.sub(r"[-_]", "", str(key).lower()))
            else redact(item, depth + 1)
            for key, item in value.items()
        }
    if isinstance(value, list | tuple | set):
        return [redact(item, depth + 1) for item in list(value)[:50]]
    return clean_text(str(value))


class JsonFormatter(logging.Formatter):
    def __init__(self, release: str) -> None:
        super().__init__()
        self.release = release

    def format(self, record: logging.LogRecord) -> str:
        fields = getattr(record, "fields", {})
        line: dict[str, Any] = {
            "level": record.levelname.lower(),
            "time": datetime.fromtimestamp(record.created, UTC)
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z"),
            "service": "ai",
            "release": self.release,
            "event": record.getMessage() if fields else "log",
            "request_id": request_id_var.get(),
            **redact(fields),
        }
        if not fields:
            line["message"] = clean_text(record.getMessage())
        if record.exc_info and record.exc_info[1]:
            error = record.exc_info[1]
            line["err"] = {
                "type": type(error).__name__,
                "message": clean_text(str(error)),
                "stack": clean_text("".join(traceback.format_exception(error))),
            }
        return json.dumps(line, ensure_ascii=False)


_logger = logging.getLogger("tarq")


def configure_logging(level: str, release: str) -> None:
    """Send every log, including uvicorn's, through the JSON formatter."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter(release))
    logging.basicConfig(level=level.upper(), handlers=[handler], force=True)
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        child = logging.getLogger(name)
        child.handlers.clear()
        child.propagate = name != "uvicorn.access"
    logging.getLogger("httpx").setLevel(logging.WARNING)


def log_event(
    event: str,
    *,
    level: int = logging.INFO,
    error: BaseException | None = None,
    **fields: Any,  # noqa: ANN401
) -> None:
    """Write one structured line. ``event`` is a stable name such as ``provider.call``."""
    _logger.log(level, event, extra={"fields": {"outcome": "ok", **fields}}, exc_info=error)
