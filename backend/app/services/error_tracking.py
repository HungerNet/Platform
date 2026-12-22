"""Errors, grouped: unhandled API exceptions and reports from the web apps.

Occurrences with the same fingerprint (where it came from, the kind of error and the place it
happened) share one row with a count and the latest details. A new kind of error, or one that
comes back after being marked resolved, is emailed to the alert list in the email settings.

No visitor details are kept: messages are scrubbed of addresses, tokens and ids, paths lose
their query strings, and a browser is recorded as "Firefox on Windows".
"""

from __future__ import annotations

import hashlib
import logging
import re
import traceback
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import TracebackType
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import APPLICATIONS, settings
from app.db.base import rows_changed
from app.db.models import ErrorEvent
from app.services import throttle
from app.services.email import get_settings, queue_email

logger = logging.getLogger("hungernet.api")

RETENTION_DAYS = 90
STACK_LIMIT = 12_000
ALERT_INTERVAL = timedelta(hours=1)
ALERTS_PER_HOUR = 10
# New kinds of errors browsers may add per hour, so nobody can fill the table with made-up ones.
NEW_CLIENT_ERRORS_PER_HOUR = 60

_APP_ROOT = Path(__file__).resolve().parents[1]
_SCRUB = (
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "<email>"),
    (re.compile(r"\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b", re.I), "<id>"),
    (re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), "<ip>"),
    (
        re.compile(r"(?i)(token|password|secret|key|code)(['\"]?\s*[=:]\s*)[^\s,)}]+"),
        r"\1\2<hidden>",
    ),
    (re.compile(r"(?i)\bbearer\s+\S+"), "Bearer <hidden>"),
    (re.compile(r"(https?://[^\s?#]+)[?#][^\s)]*"), r"\1"),
    (re.compile(r"\b(?=[\w-]*\d)[A-Za-z0-9_-]{32,}\b"), "<value>"),
)


def scrub(text: str) -> str:
    for pattern, replacement in _SCRUB:
        text = pattern.sub(replacement, text)
    return text


def fingerprint(source: str, kind: str, location: str | None, message: str) -> str:
    # Numbers and quoted values vary between occurrences of one error. (The apostrophe in
    # "can't" doesn't start a quote.)
    shape = re.sub(r"(?<!\w)'[^']*'|\"[^\"]*\"|\d+", "?", message)
    return hashlib.sha256("\0".join((source, kind, location or "", shape)).encode()).hexdigest()


def _where(trace: TracebackType | None) -> str | None:
    """``services/teams.py:41 in load``: the innermost frame that is our own code."""
    found = None
    for frame in traceback.extract_tb(trace):
        path = Path(frame.filename)
        if path.is_relative_to(_APP_ROOT):
            found = f"{path.relative_to(_APP_ROOT).as_posix()}:{frame.lineno} in {frame.name}"
    return found


async def _alert(db: AsyncSession, row: ErrorEvent, *, regression: bool) -> None:
    now = datetime.now(UTC)
    last = row.alerted_at
    if last is not None:
        last = last.replace(tzinfo=UTC) if last.tzinfo is None else last
        if now - last < ALERT_INTERVAL:
            return
    recipients = (await get_settings(db)).error_alert_recipients
    if not recipients:
        return
    if not await throttle.allow("error-alerts", "all", limit=ALERTS_PER_HOUR, window_seconds=3600):
        return
    row.alerted_at = now
    for address in recipients:
        await queue_email(
            db,
            template="error_alert",
            to=address,
            context={
                "kind": row.kind,
                "message": row.message,
                "source": row.source,
                "location": row.location,
                "count": row.count,
                "regression": regression,
                "url": f"{APPLICATIONS['admin'].origin}/errors/{row.id}",
            },
        )


async def record(
    db: AsyncSession,
    *,
    source: str,
    kind: str,
    message: str,
    location: str | None = None,
    stack: str | None = None,
    context: dict[str, Any] | None = None,
) -> ErrorEvent | None:
    """Count one occurrence and commit. Returns None when it was dropped (over the cap)."""
    kind = scrub(kind)[:120] or "Error"
    message = scrub(message)[:500]
    location = location[:255] if location else None
    key = fingerprint(source, kind, location, message)
    details = {
        "message": message,
        "last_context": {name: value for name, value in (context or {}).items() if value},
        "last_stack": scrub(stack)[:STACK_LIMIT] if stack else None,
        "last_seen_at": datetime.now(UTC),
    }
    row = await db.scalar(select(ErrorEvent).where(ErrorEvent.fingerprint == key))
    if row is None:
        if source != "api" and not await throttle.allow(
            "client-errors", "new", limit=NEW_CLIENT_ERRORS_PER_HOUR, window_seconds=3600
        ):
            return None
        row = ErrorEvent(
            fingerprint=key, source=source, kind=kind, location=location, count=1, **details
        )
        db.add(row)
        try:
            await db.flush()
        except IntegrityError:  # another request recorded the same new error first
            await db.rollback()
            return await _count_again(db, key, details)
        await _alert(db, row, regression=False)
        await db.commit()
        return row
    return await _count_again(db, key, details)


async def _count_again(db: AsyncSession, key: str, details: dict[str, Any]) -> ErrorEvent | None:
    await db.execute(
        update(ErrorEvent)
        .where(ErrorEvent.fingerprint == key)
        .values(count=ErrorEvent.count + 1, **details)
        .execution_options(synchronize_session=False)
    )
    row = await db.scalar(
        select(ErrorEvent)
        .where(ErrorEvent.fingerprint == key)
        .execution_options(populate_existing=True)
    )
    if row is not None and row.status == "resolved":
        row.status = "open"
        row.resolved_at = None
        await _alert(db, row, regression=True)
    await db.commit()
    return row


async def capture(
    session_factory: Any,
    error: BaseException,
    *,
    task: str | None = None,
    method: str | None = None,
    route: str | None = None,
    request_id: str | None = None,
) -> None:
    """Record an exception from the API itself (a request or a background task). Never raises."""
    if not settings.error_tracking_enabled:
        return
    place = f"{method} {route}" if route else task
    # Database errors quote the statement and its values: keep the first line's reason only.
    message = str(error).splitlines()[0] if str(error) else type(error).__name__
    if isinstance(error, SQLAlchemyError):
        message = message.split("[", 1)[0].strip() or type(error).__name__
    try:
        async with session_factory() as db:
            await record(
                db,
                source="api",
                kind=type(error).__name__,
                message=message,
                location=_where(error.__traceback__) or place,
                stack="".join(traceback.format_tb(error.__traceback__)),
                context={
                    "where": place,
                    "request_id": request_id,
                    "release": settings.release,
                },
            )
    except Exception:
        logger.exception("error_tracking_failed")


async def purge(db: AsyncSession) -> int:
    cutoff = datetime.now(UTC) - timedelta(days=RETENTION_DAYS)
    result = await db.execute(delete(ErrorEvent).where(ErrorEvent.last_seen_at < cutoff))
    await db.commit()
    return rows_changed(result)
