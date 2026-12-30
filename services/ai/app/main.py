"""Entry point: ``uvicorn app.main:create_app --factory`` or ``python -m app.main``."""

import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI

from app.api.live_routes import Invalid, live, on_invalid
from app.api.routes import health, internal
from app.core.config import ConfigError, Settings, load_settings
from app.core.errors import install_error_handlers
from app.core.filter_env import filter_ai_env
from app.core.logging import configure_logging, log_event
from app.core.middleware import InternalRequestMiddleware
from app.core.paths import PRODUCT_CONFIG_DIR
from app.core.product_config import load_checked, load_rubrics
from app.core.signature import SignatureVerifier
from app.duo.memory import Memory
from app.evaluation.again import SecondLook
from app.graphs.duo import Opponent
from app.graphs.evaluation import Evaluator
from app.graphs.group import Discussion
from app.media.ffmpeg import Ffmpeg
from app.media.files import Files
from app.media.service import Media
from app.providers.registry import build_providers


def create_app(settings: Settings | None = None) -> FastAPI:
    """Check everything first, so a bad configuration never opens a port."""
    settings = settings or load_settings()
    rubrics = load_rubrics()
    providers = build_providers(settings)
    config = load_checked(settings.provider_config_file, "config/providers")
    limits = load_checked(PRODUCT_CONFIG_DIR / "limits.json", "config/limits")
    agents = load_checked(PRODUCT_CONFIG_DIR / "group.json", "config/group")["agents"]
    memory, files = Memory(settings), Files()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        await providers.close()
        await files.close()
        await memory.close()

    app = FastAPI(title="tarq-ai", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    app.state.rubrics = rubrics
    app.state.providers = providers
    app.state.memory = memory
    app.state.media = Media(providers.stt, config["stt"], files, Ffmpeg())
    app.state.evaluator = Evaluator(providers.llm, providers.slots, rubrics, limits)
    app.state.second_look = SecondLook(providers.llm["judge"], providers.slots, rubrics)
    app.state.opponent = Opponent(providers.llm["opponent"], providers.tts, config, limits, memory)
    app.state.discussion = Discussion(
        providers.llm["group_agent"], providers.tts, config, limits, agents, memory
    )
    install_error_handlers(app)
    app.add_exception_handler(Invalid, on_invalid)
    app.include_router(health)
    app.include_router(live)
    app.include_router(internal)
    app.add_middleware(InternalRequestMiddleware, verifier=SignatureVerifier(settings.hmac_keys))
    return app


def main() -> None:
    filter_ai_env()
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
