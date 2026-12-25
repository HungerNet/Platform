"""Per-account protection for passwords and codes.

IP rate limits (app/core/middleware.py) stop floods from one address; they don't stop a guesser
spread over many addresses. Here failures are counted per *account* (or per sign-in name, so a
name that doesn't exist behaves the same as one that does): after ``AUTH_FAILURE_LIMIT``
failures within ``AUTH_FAILURE_WINDOW_SECONDS`` the account's sign-in is locked for
``LOCKOUT_BASE_SECONDS``, doubling with each further failure up to ``LOCKOUT_MAX_SECONDS``.
A success clears the count.

``allow()`` is a plain quota for things that send email (a password reset request, a new
verification link), so a mailbox can't be flooded through us.

Counters live in Redis when the API has it (shared by every worker) and in process memory
otherwise (tests, ``RATE_LIMIT_ENABLED=false``). Subjects are hashed: no email addresses or
usernames end up in Redis keys.
"""

from __future__ import annotations

import hashlib
import logging
import math
import time
from typing import Any

from fastapi import HTTPException, status
from redis.exceptions import RedisError

from app.core.config import settings

logger = logging.getLogger("hungernet.api")
_PREFIX = "hungernet:throttle"
# In one step, so a counter can't be left without an end (and lock somebody out for good).
_INCR_SCRIPT = """
local count = redis.call('INCR', KEYS[1])
if count == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return count
"""


class _MemoryBackend:
    def __init__(self) -> None:
        self.values: dict[str, tuple[int, float]] = {}

    def _live(self, key: str) -> tuple[int, float] | None:
        entry = self.values.get(key)
        if entry is None:
            return None
        if entry[1] <= time.monotonic():
            self.values.pop(key, None)
            return None
        return entry

    async def incr(self, key: str, ttl: int) -> int:
        entry = self._live(key)
        if entry is None:
            self.values[key] = (1, time.monotonic() + ttl)
            return 1
        self.values[key] = (entry[0] + 1, entry[1])
        return entry[0] + 1

    async def ttl(self, key: str) -> int:
        entry = self._live(key)
        return 0 if entry is None else max(1, math.ceil(entry[1] - time.monotonic()))

    async def set(self, key: str, ttl: int) -> None:
        self.values[key] = (1, time.monotonic() + ttl)

    async def delete(self, *keys: str) -> None:
        for key in keys:
            self.values.pop(key, None)


class _RedisBackend:
    def __init__(self, redis: Any) -> None:
        self.redis = redis

    async def incr(self, key: str, ttl: int) -> int:
        return int(await self.redis.eval(_INCR_SCRIPT, 1, key, ttl))

    async def ttl(self, key: str) -> int:
        remaining = int(await self.redis.ttl(key))
        return max(0, remaining)

    async def set(self, key: str, ttl: int) -> None:
        await self.redis.set(key, "1", ex=ttl)

    async def delete(self, *keys: str) -> None:
        if keys:
            await self.redis.delete(*keys)


_memory = _MemoryBackend()
_redis: _RedisBackend | None = None


def configure(redis: Any | None) -> None:
    """Use Redis for counters (called at startup); ``None`` falls back to process memory."""
    global _redis
    _redis = _RedisBackend(redis) if redis is not None else None


def reset() -> None:
    """Forget every in-memory counter (tests)."""
    _memory.values.clear()


async def _call(method: str, *args: Any) -> Any:
    if _redis is not None:
        try:
            return await getattr(_redis, method)(*args)
        except (RedisError, OSError):
            logger.warning("throttle_redis_unavailable", extra={"operation": method})
    return await getattr(_memory, method)(*args)


def _key(kind: str, scope: str, subject: str) -> str:
    digest = hashlib.sha256(subject.strip().lower().encode("utf-8")).hexdigest()[:32]
    return f"{_PREFIX}:{kind}:{scope}:{digest}"


def _wait_text(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} second{'s' if seconds != 1 else ''}"
    minutes = math.ceil(seconds / 60)
    return f"{minutes} minute{'s' if minutes != 1 else ''}"


def too_many_attempts(seconds: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail={
            "code": "too_many_attempts",
            "message": f"Too many attempts. Try again in {_wait_text(seconds)}.",
        },
        headers={"Retry-After": str(seconds)},
    )


async def ensure_not_locked(scope: str, subject: str) -> None:
    """Raise ``429 too_many_attempts`` while ``subject`` is locked out of ``scope``."""
    remaining = await _call("ttl", _key("lock", scope, subject))
    if remaining > 0:
        raise too_many_attempts(remaining)


async def record_failure(scope: str, subject: str) -> int:
    """Count a failed attempt; returns the lock length it triggered (0 when not locked yet)."""
    count = await _call("incr", _key("fail", scope, subject), settings.auth_failure_window_seconds)
    if count < settings.auth_failure_limit:
        return 0
    lock = min(
        settings.lockout_base_seconds * 2 ** (count - settings.auth_failure_limit),
        settings.lockout_max_seconds,
    )
    await _call("set", _key("lock", scope, subject), lock)
    logger.info("auth_lockout", extra={"scope": scope, "failures": count, "seconds": lock})
    return int(lock)


async def record_success(scope: str, subject: str) -> None:
    await _call("delete", _key("fail", scope, subject), _key("lock", scope, subject))


async def allow(scope: str, subject: str, *, limit: int, window_seconds: int) -> bool:
    """A fixed-window quota: ``False`` once ``limit`` uses happened inside the window."""
    count = await _call("incr", _key("quota", scope, subject), window_seconds)
    return count <= limit


async def retry_after(scope: str, subject: str) -> int:
    return int(await _call("ttl", _key("quota", scope, subject)))
