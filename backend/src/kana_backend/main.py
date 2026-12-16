"""FastAPI application factory.

Run with: uvicorn kana_backend.main:create_app --factory
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from kana_ml.inference import Predictor, load_predictor

from kana_backend.body_limit import BodyLimitMiddleware
from kana_backend.config import Settings
from kana_backend.consents import router as consents_router
from kana_backend.db import create_db_engine, create_session_factory, run_migrations
from kana_backend.frontend import mount_frontend
from kana_backend.review import router as review_router
from kana_backend.review_export import router as review_export_router
from kana_backend.samples import router as samples_router
from kana_backend.writers import router as writers_router


def create_app(settings: Settings | None = None, predictor: Predictor | None = None) -> FastAPI:
    settings = settings or Settings()
    # Passed explicitly: values from .env do not reach os.environ, which kana_ml reads.
    predictor = predictor or load_predictor(
        settings.predictor, settings.model_dir, settings.fusion_weight
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        settings.data_dir.mkdir(parents=True, exist_ok=True)
        engine = create_db_engine(settings.db_path)
        run_migrations(engine)
        app.state.session_factory = create_session_factory(engine)
        yield
        engine.dispose()

    app = FastAPI(title="Kana backend", lifespan=lifespan)
    app.state.predictor = predictor
    app.state.reviewer_tokens = settings.reviewer_tokens
    app.state.db_path = settings.db_path
    app.add_middleware(BodyLimitMiddleware, max_body_bytes=settings.max_body_bytes)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "Authorization"],
        allow_credentials=False,
        expose_headers=["Content-Disposition"],
    )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        # Same shape as sample validation errors: a list of strings.
        details = [f"{'.'.join(str(p) for p in e['loc'][1:])}: {e['msg']}" for e in exc.errors()]
        return JSONResponse({"detail": details}, status_code=422)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    app.include_router(samples_router)
    app.include_router(consents_router)
    app.include_router(review_router)
    app.include_router(review_export_router)
    app.include_router(writers_router)
    if settings.frontend_dist:  # last: its catch-all route must not shadow the API
        mount_frontend(app, settings.frontend_dist)
    return app
