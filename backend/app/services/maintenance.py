"""Housekeeping in the API process: retention, and backups when they're due."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.config import settings
from app.db.models import (
    AppRefreshToken,
    AuditEvent,
    BackupRun,
    MinecraftLinkCode,
    OAuthTransaction,
    Session,
)
from app.services import error_tracking, inbox
from app.services.backup import service as backups
from app.services.email.service import purge as purge_email
from app.services.hungerapi import tokens as hungerapi
from app.services.minecraft import monitor as minecraft_monitor
from app.services.minecraft import rankings as minecraft_rankings
from app.services.minecraft import winners as minecraft_winners

logger = logging.getLogger("hungernet.api")

CHECK_SECONDS = 300
PURGE_INTERVAL = timedelta(hours=6)
# How long a sign-in stays on record after it ended.
ENDED_SESSIONS_KEPT = timedelta(days=30)


async def purge_sign_ins(db: AsyncSession, now: datetime) -> None:
    """Sessions that ended a while ago, and refresh tokens that were replaced or ran out.

    A replaced token has to stay for a while: seeing it again is how a stolen one is noticed
    (auth/apps.py). Once it's gone it is refused like any unknown token. A token always ends
    before the ones that came after it, so what's left never misses its successor.
    """
    ended = now - ENDED_SESSIONS_KEPT
    await db.execute(
        delete(AppRefreshToken).where(
            or_(AppRefreshToken.revoked_at < ended, AppRefreshToken.expires_at < ended)
        )
    )
    # Takes the session's own tokens along (ON DELETE CASCADE).
    await db.execute(
        delete(Session).where(
            or_(
                Session.revoked_at < ended,
                Session.expires_at < ended,
                Session.last_seen_at < ended - timedelta(days=settings.session_idle_days),
            )
        )
    )


async def purge_audit_events(db: AsyncSession, now: datetime) -> None:
    """The activity log is kept for good unless ``AUDIT_RETENTION_DAYS`` says otherwise."""
    if settings.audit_retention_days:
        oldest = now - timedelta(days=settings.audit_retention_days)
        await db.execute(delete(AuditEvent).where(AuditEvent.created_at < oldest))


async def purge(session_factory: Any) -> None:
    async with session_factory() as db:
        await purge_email(db)
        await error_tracking.purge(db)
        await inbox.purge(db)
        await minecraft_monitor.purge(db)
        await minecraft_rankings.purge(db)
        now = datetime.now(UTC)
        await purge_sign_ins(db, now)
        await purge_audit_events(db, now)
        # Sign-in and linking steps nobody finished.
        yesterday = now - timedelta(days=1)
        for model in (OAuthTransaction, MinecraftLinkCode):
            await db.execute(delete(model).where(model.expires_at < yesterday))
        kept = select(BackupRun.id).order_by(BackupRun.started_at.desc()).limit(backups.RUNS_KEPT)
        ids = list(await db.scalars(kept))
        if len(ids) == backups.RUNS_KEPT:
            await db.execute(delete(BackupRun).where(BackupRun.id.not_in(ids)))
        await db.commit()


async def run(engine: AsyncEngine, session_factory: Any) -> None:
    last_purge: datetime | None = None
    while True:
        try:
            now = datetime.now(UTC)
            if last_purge is None or now - last_purge >= PURGE_INTERVAL:
                await purge(session_factory)
                last_purge = now
            async with session_factory() as db:
                started = (
                    await backups.start(db, trigger="schedule") if await backups.due(db) else None
                )
            if started is not None:
                await backups.execute(engine, session_factory, started.id)
            async with session_factory() as db:
                await minecraft_winners.settle(db)
            async with session_factory() as db:
                await hungerapi.upkeep(db)
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.exception("maintenance_error")
            await error_tracking.capture(session_factory, error, task="maintenance")
        await asyncio.sleep(CHECK_SECONDS)
