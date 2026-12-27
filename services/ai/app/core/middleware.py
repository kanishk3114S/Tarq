"""Request id, body limit, signature check and access log, as plain ASGI so streams are never buffered."""

import logging
import re
import secrets
import time

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import error_response
from app.core.logging import log_event, request_id_var
from app.core.signature import SignatureVerifier

MAX_BODY_BYTES = 1_048_576
OPEN_PATHS = frozenset({"/health/live"})
_REQUEST_ID = re.compile(r"req_[A-Za-z0-9_-]{16,64}")


class InternalRequestMiddleware:
    """Everything except the liveness check must be signed."""

    def __init__(self, app: ASGIApp, verifier: SignatureVerifier) -> None:
        self.app = app
        self.verifier = verifier

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        incoming = headers.get("x-request-id", "")
        request_id = incoming if _REQUEST_ID.fullmatch(incoming) else f"req_{secrets.token_hex(12)}"
        context = request_id_var.set(request_id)
        started = time.perf_counter()
        status = 0

        async def send_tracked(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                MutableHeaders(scope=message)["x-request-id"] = request_id
            await send(message)

        try:
            await self._handle(scope, receive, send_tracked, headers)
        finally:
            log_event(
                "http.request",
                method=scope["method"],
                path=scope["path"],
                status=status,
                duration_ms=round((time.perf_counter() - started) * 1000),
                outcome="ok" if 0 < status < 400 else "rejected",
            )
            request_id_var.reset(context)

    async def _handle(self, scope: Scope, receive: Receive, send: Send, headers: Headers) -> None:
        if scope["path"] in OPEN_PATHS:
            await self.app(scope, receive, send)
            return
        body = await self._read_body(receive)
        if body is None:
            await error_response("FILE_TOO_LARGE", "That request is too large.")(scope, receive, send)
            return
        query = scope["query_string"].decode("latin-1")
        path = scope["raw_path"].decode("latin-1").split("?")[0] + (f"?{query}" if query else "")
        reason = self.verifier.check(
            method=scope["method"],
            path=path,
            timestamp=headers.get("x-tarq-timestamp"),
            signature=headers.get("x-tarq-signature"),
            body=body,
        )
        if reason:
            # The caller learns only that it was refused. The reason is for our logs.
            log_event("auth.signature_refused", level=logging.WARNING, reason=reason, outcome="rejected")
            await error_response("UNAUTHENTICATED", "This request is not signed correctly.")(
                scope, receive, send
            )
            return
        await self.app(scope, _replay(body, receive), send)

    @staticmethod
    async def _read_body(receive: Receive) -> bytes | None:
        chunks = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return bytes(chunks)
            chunks += message.get("body", b"")
            if len(chunks) > MAX_BODY_BYTES:
                return None
            if not message.get("more_body", False):
                return bytes(chunks)


def _replay(body: bytes, receive: Receive) -> Receive:
    """Hand the already-read body to the app once, then pass through real messages such as disconnects."""
    delivered = False

    async def replay() -> Message:
        nonlocal delivered
        if delivered:
            return await receive()
        delivered = True
        return {"type": "http.request", "body": body, "more_body": False}

    return replay
