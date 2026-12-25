from __future__ import annotations

import logging
import re
import time
import uuid
from typing import Any

from fastapi import Request
from redis.exceptions import RedisError
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import JSONResponse, Response

from app.core.client_ip import WORKERS_EGRESS, client_ip, rate_limit_key
from app.core.config import settings

logger = logging.getLogger("hungernet.api")

# Uploads get a new random name each time (services/media_service.py), so a browser can keep one
# for good. Caches in between let go after an hour: a removed picture has to disappear.
MEDIA_CACHE = "public, max-age=31536000, s-maxage=3600, immutable"

_REQUEST_ID = re.compile(r"[A-Za-z0-9._-]{1,64}")

_RATE_SCRIPT = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local cutoff = now - tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, cutoff)
local count = redis.call('ZCARD', key)
if count >= limit then
  return 0
end
redis.call('ZADD', key, now, ARGV[4])
redis.call('PEXPIRE', key, tonumber(ARGV[2]))
return count + 1
"""


class RequestContextMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        # A caller may name its request, but not write what it likes into our logs.
        request_id = request.headers.get("x-request-id", "")
        if not _REQUEST_ID.fullmatch(request_id):
            request_id = str(uuid.uuid4())
        request.state.request_id = request_id
        started = time.monotonic()
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        logger.info(
            "request_complete",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": round((time.monotonic() - started) * 1000, 2),
            },
        )
        return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        response.headers.setdefault(
            "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
        )
        # Crawlers may read the API (pages are built from it), but its answers aren't search
        # results. Pictures are.
        if not request.url.path.startswith("/media/"):
            response.headers.setdefault("X-Robots-Tag", "noindex")
        elif response.status_code in (200, 206, 304):
            response.headers.setdefault("Cache-Control", MEDIA_CACHE)
        response.headers.setdefault("Cache-Control", "no-store")
        if request.url.scheme == "https":
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        if "Server" in response.headers:
            del response.headers["Server"]
        return response


# Sign-in steps: passwords and codes. Each is also limited per account (app/services/throttle).
_AUTH_PATHS = {
    "/api/v1/auth/login",
    "/api/v1/auth/mfa/setup",
    "/api/v1/auth/mfa/verify",
    "/api/v1/auth/mfa/challenge/setup",
    "/api/v1/auth/mfa/challenge/verify",
    "/api/v1/auth/sudo",
    "/api/v1/auth/sudo/passkey",
    "/api/v1/auth/sudo/passkey/options",
    "/api/v1/auth/passkeys/login",
    "/api/v1/auth/passkeys/login/options",
    "/api/v1/users/me/password",
    "/api/v1/users/me/mfa/disable",
}
# Things that create accounts or send email: a handful per minute is plenty for a person.
_STRICT_PATHS = {
    "/api/v1/auth/register",
    "/api/v1/auth/password/forgot",
    "/api/v1/auth/password/reset",
    "/api/v1/auth/password/reset/check",
    "/api/v1/auth/email/verify",
    "/api/v1/auth/sudo/email-code",
    "/api/v1/users/me/email/verification",
    "/api/v1/users/me/export",
}


# Only against floods: when Redis is down, public pages go on without it.
_READS = "reads"


class RedisRateLimitMiddleware(BaseHTTPMiddleware):
    def _bucket(self, request: Request) -> tuple[str, int] | None:
        """The bucket a request counts against, and that bucket's limit per window."""
        path = request.url.path
        method = request.method.upper()
        if path.startswith("/api/v1/auth/oauth/"):
            return f"oauth:{path}", settings.rate_limit_auth_requests
        if method == "POST" and path in _AUTH_PATHS:
            return f"auth:{path}", settings.rate_limit_auth_requests
        if method in {"POST", "GET"} and path in _STRICT_PATHS:
            return f"strict:{path}", settings.rate_limit_strict_requests
        if path in {"/api/v1/telemetry/errors", "/api/v1/email/unsubscribe"}:
            return f"public:{path}", settings.rate_limit_auth_requests
        if path == "/api/v1/users/me/presence/heartbeat":
            return "presence-heartbeat", settings.rate_limit_requests
        if method in {"POST", "PATCH", "PUT", "DELETE"} and path.startswith("/api/v1/users/me"):
            return "user-mutations", settings.rate_limit_requests
        if path.startswith("/api/v1/admin/"):
            return "admin", settings.rate_limit_requests
        if not path.startswith("/api/v1/") or path.startswith("/api/v1/health/"):
            return None  # uploaded pictures and health checks
        if method in {"POST", "PATCH", "PUT", "DELETE"}:
            return "writes", settings.rate_limit_write_requests
        if method == "GET" and client_ip(request) != str(WORKERS_EGRESS):
            # Workers build pages for every visitor from one address, and cache what they read.
            return _READS, settings.rate_limit_read_requests
        return None

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if not settings.rate_limit_enabled:
            return await call_next(request)

        match = self._bucket(request)
        if match is None:
            return await call_next(request)
        bucket, limit = match

        redis: Any = getattr(request.app.state, "redis", None)
        if redis is None and bucket == _READS:
            return await call_next(request)
        if redis is None:
            logger.error("rate_limit_redis_unavailable", extra={"path": request.url.path})
            return JSONResponse(
                status_code=503,
                content={
                    "code": "rate_limit_unavailable",
                    "message": "Request protection is unavailable",
                },
            )

        address = rate_limit_key(client_ip(request))
        window_ms = settings.rate_limit_window_seconds * 1000
        now_ms = int(time.time() * 1000)
        key = f"hungernet:ratelimit:{bucket}:{address}"
        try:
            count = await redis.eval(
                _RATE_SCRIPT,
                1,
                key,
                now_ms,
                window_ms,
                limit,
                uuid.uuid4().hex,
            )
        except RedisError:
            if bucket == _READS:
                logger.warning("rate_limit_skipped", extra={"path": request.url.path})
                return await call_next(request)
            logger.exception("rate_limit_redis_error", extra={"path": request.url.path})
            return JSONResponse(
                status_code=503,
                content={
                    "code": "rate_limit_unavailable",
                    "message": "Request protection is unavailable",
                },
            )

        if int(count) == 0:
            return JSONResponse(
                status_code=429,
                content={"code": "rate_limited", "message": "Too many requests"},
                headers={"Retry-After": str(settings.rate_limit_window_seconds)},
            )
        return await call_next(request)
