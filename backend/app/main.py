import asyncio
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
from app.core.client_ip import ClientIPMiddleware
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
from app.db.session import SessionLocal, engine
from app.services import error_tracking, maintenance, release_import, throttle
from app.services.bootstrap import run_startup_bootstrap
from app.services.email import EmailWorker
from app.services.minecraft import monitor as minecraft_monitor

configure_logging(settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    redis = Redis.from_url(settings.redis_url, decode_responses=True)
    if settings.rate_limit_enabled:
        await redis.ping()
        throttle.configure(redis)
    app.state.redis = redis
    if settings.proxy_shared_secret is None:
        logging.getLogger("hungernet.api").warning(
            "PROXY_SHARED_SECRET isn't set: visitors of the sites share one rate limit"
        )
    await run_startup_bootstrap(SessionLocal)
    tasks = [
        asyncio.create_task(maintenance.run(engine, SessionLocal), name="maintenance"),
        asyncio.create_task(release_import.run(SessionLocal), name="releases"),
    ]
    if settings.minecraft_monitor_enabled:
        tasks.append(asyncio.create_task(minecraft_monitor.run(SessionLocal), name="minecraft"))
    if settings.email_worker_enabled:
        tasks.append(asyncio.create_task(EmailWorker(SessionLocal).run(), name="email"))
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        throttle.configure(None)
        await redis.aclose()


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="HungerNet platform API.",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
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
    expose_headers=["X-Total-Count", "X-Request-ID", "Retry-After"],
)

app.add_middleware(RedisRateLimitMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RequestContextMiddleware)
# Added last, so it runs first: everything after it sees the visitor's address, not a proxy's.
app.add_middleware(
    ClientIPMiddleware,
    trusted=settings.trusted_proxies,
    shared_secret=settings.proxy_shared_secret.get_secret_value()
    if settings.proxy_shared_secret
    else None,
)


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
    route = request.scope.get("route")
    await error_tracking.capture(
        SessionLocal,
        exception,
        method=request.method,
        route=getattr(route, "path", None) or request.url.path,
        request_id=getattr(request.state, "request_id", None),
    )
    return JSONResponse(
        status_code=500,
        content={
            "code": "internal_error",
            "message": "An unexpected error occurred",
            "requestId": getattr(request.state, "request_id", None),
        },
    )
