"""Errors in the shared envelope (PRD 41.1, Appendix E)."""

import logging
from collections.abc import Sequence
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.core.contracts import error_status
from app.core.logging import log_event, request_id_var


class AppError(Exception):
    """An expected failure. ``message`` is safe to show; the cause is only logged."""

    def __init__(self, code: str, message: str, *, retryable: bool = False) -> None:
        if code not in error_status():
            raise ValueError(f"Unknown error code: {code}")
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable


def envelope(
    code: str, message: str, *, retryable: bool = False, details: Sequence[dict[str, str]] = ()
) -> dict[str, Any]:
    return {
        "success": False,
        "error": {"code": code, "message": message, "details": list(details), "retryable": retryable},
        "meta": {"request_id": request_id_var.get()},
    }


def error_response(
    code: str, message: str, *, retryable: bool = False, details: Sequence[dict[str, str]] = ()
) -> JSONResponse:
    body = envelope(code, message, retryable=retryable, details=details)
    return JSONResponse(body, status_code=error_status()[code])


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def on_app_error(_: Request, error: AppError) -> JSONResponse:
        log_event("http.rejected", level=logging.WARNING, code=error.code, outcome="rejected")
        return error_response(error.code, error.message, retryable=error.retryable)

    @app.exception_handler(RequestValidationError)
    async def on_invalid(_: Request, error: RequestValidationError) -> JSONResponse:
        details = [
            {"field": ".".join(str(part) for part in item["loc"][1:]), "issue": item["type"]}
            for item in error.errors()[:50]
        ]
        return error_response("VALIDATION_ERROR", "The request does not match its contract.", details=details)

    @app.exception_handler(HTTPException)
    async def on_http_error(_: Request, error: HTTPException) -> JSONResponse:
        code = "NOT_FOUND" if error.status_code in (404, 405) else "BAD_REQUEST"
        return error_response(
            code, "There is nothing here." if code == "NOT_FOUND" else "That request is not valid."
        )

    @app.exception_handler(Exception)
    async def on_crash(_: Request, error: Exception) -> JSONResponse:
        log_event("http.error", level=logging.ERROR, error=error, outcome="error")
        return error_response("INTERNAL_ERROR", "The ai service failed.", retryable=True)
