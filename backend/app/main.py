import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from redis.asyncio import Redis
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.responses import JSONResponse
from starlette.staticfiles import StaticFiles

from app.api.v1.router import router as v1_router
from app.core.config import (
    API_ROUTE_PREFIX,
    CORS_ORIGINS,
    settings,
)
from app.core.middleware import (
    RedisRateLimitMiddleware,
    RequestContextMiddleware,
    SecurityHeadersMiddleware,
)
from app.core.observability import configure_logging
from app.db.session import SessionLocal
from app.services.bootstrap import run_startup_bootstrap

configure_logging(settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    redis = Redis.from_url(settings.redis_url, decode_responses=True)
    if settings.rate_limit_enabled:
        await redis.ping()
    app.state.redis = redis
    await run_startup_bootstrap(SessionLocal)
    try:
        yield
    finally:
        await redis.aclose()


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="HungerNet platform API.",
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)

app.include_router(v1_router, prefix=API_ROUTE_PREFIX)

avatar_storage_dir = Path(settings.avatar_storage_dir)
avatar_storage_dir.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=avatar_storage_dir), name="media")

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(CORS_ORIGINS),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-Request-ID"],
)

app.add_middleware(RedisRateLimitMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RequestContextMiddleware)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exception: StarletteHTTPException) -> JSONResponse:
    # ``detail`` may be a plain message or {"code": ..., "message": ...} for machine-readable
    # errors such as ``sudo_required``.
    code = "http_error"
    detail = exception.detail if isinstance(exception.detail, str) else "Request failed"
    if isinstance(exception.detail, dict):
        code = str(exception.detail.get("code") or code)
        detail = str(exception.detail.get("message") or detail)
    return JSONResponse(
        status_code=exception.status_code,
        content={
            "code": code,
            "message": detail,
            "requestId": getattr(request.state, "request_id", None),
        },
        headers=exception.headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exception: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "code": "validation_error",
            "message": "Request validation failed",
            "fields": [
                {"field": ".".join(str(part) for part in error["loc"]), "message": error["msg"]}
                for error in exception.errors()
            ],
            "requestId": getattr(request.state, "request_id", None),
        },
    )


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exception: Exception) -> JSONResponse:
    logging.getLogger("hungernet.api").exception(
        "unhandled_exception",
        extra={"request_id": getattr(request.state, "request_id", None), "path": request.url.path},
    )
    return JSONResponse(
        status_code=500,
        content={
            "code": "internal_error",
            "message": "An unexpected error occurred",
            "requestId": getattr(request.state, "request_id", None),
        },
    )
