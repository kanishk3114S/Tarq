"""Entry point: ``uvicorn app.main:create_app --factory`` or ``python -m app.main``."""

import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI

from app.api.routes import health, internal
from app.core.config import ConfigError, Settings, load_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging, log_event
from app.core.middleware import InternalRequestMiddleware
from app.core.product_config import load_rubrics
from app.core.signature import SignatureVerifier
from app.providers.registry import build_providers


def create_app(settings: Settings | None = None) -> FastAPI:
    """Check everything first, so a bad configuration never opens a port."""
    settings = settings or load_settings()
    rubrics = load_rubrics()
    providers = build_providers(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        await providers.close()

    app = FastAPI(title="tarq-ai", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    app.state.rubrics = rubrics
    app.state.providers = providers
    install_error_handlers(app)
    app.include_router(health)
    app.include_router(internal)
    app.add_middleware(InternalRequestMiddleware, verifier=SignatureVerifier(settings.hmac_keys))
    return app


def main() -> None:
    try:
        settings = load_settings()
        app = create_app(settings)
    except ConfigError as error:
        sys.stderr.write(f"ai did not start. {error}\n")
        raise SystemExit(1) from None
    configure_logging(settings.log_level, settings.release)
    log_event("process.started", app_env=settings.app_env)
    uvicorn.run(
        app,
        host=settings.bind_host,
        port=settings.port,
        log_config=None,
        access_log=False,
        timeout_graceful_shutdown=50,
    )


if __name__ == "__main__":
    main()
