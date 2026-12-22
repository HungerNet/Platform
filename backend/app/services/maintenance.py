"""Housekeeping in the API process: retention, and backups when they're due."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine

from app.db.models import BackupRun, MinecraftLinkCode, OAuthTransaction
from app.services import error_tracking, inbox
from app.services.backup import service as backups
from app.services.email.service import purge as purge_email
from app.services.minecraft import monitor as minecraft_monitor
from app.services.minecraft import rankings as minecraft_rankings
from app.services.minecraft import winners as minecraft_winners

logger = logging.getLogger("hungernet.api")

CHECK_SECONDS = 300
PURGE_INTERVAL = timedelta(hours=6)


async def purge(session_factory: Any) -> None:
    async with session_factory() as db:
        await purge_email(db)
        await error_tracking.purge(db)
        await inbox.purge(db)
        await minecraft_monitor.purge(db)
        await minecraft_rankings.purge(db)
        # Sign-in and linking steps nobody finished.
        yesterday = datetime.now(UTC) - timedelta(days=1)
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
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.exception("maintenance_error")
            await error_tracking.capture(session_factory, error, task="maintenance")
        await asyncio.sleep(CHECK_SECONDS)
