"""Player counts and uptime over time.

Every ``EVERY_MINUTES`` each monitored server gets one sample. The server's own mod is asked
first (it reports every minute); without a fresh report the server is pinged from here. A
stretch without samples means the API wasn't measuring, so it counts neither as up nor down.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import case, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import MinecraftSample, MinecraftServer
from app.services.minecraft import skins
from app.services.minecraft.ping import PingError, ping

logger = logging.getLogger("hungernet.api")

EVERY_MINUTES = 5
REPORT_FRESH = timedelta(minutes=3)
KEPT_DAYS = 400
MINUTES_PER_DAY = 24 * 60


@dataclass(frozen=True)
class Range:
    minutes: int
    bucket: int
    """Minutes per point of the graph."""


RANGES = {
    "24h": Range(MINUTES_PER_DAY, 10),
    "7d": Range(7 * MINUTES_PER_DAY, 60),
    "30d": Range(30 * MINUTES_PER_DAY, 6 * 60),
    "90d": Range(90 * MINUTES_PER_DAY, 12 * 60),
    "1y": Range(365 * MINUTES_PER_DAY, 2 * MINUTES_PER_DAY),
}


@dataclass(frozen=True)
class Point:
    at: datetime
    average: float
    peak: int
    uptime: float


@dataclass(frozen=True)
class History:
    points: Sequence[Point]
    uptime: float | None
    """Share of measurements that found the server up, 0 to 1. ``None`` without any."""
    average: float | None
    peak: int | None
    peak_at: datetime | None
    since: datetime | None


def current_minute() -> int:
    return int(time.time() // 60)


def at_minute(minute: int) -> datetime:
    return datetime.fromtimestamp(minute * 60, UTC)


def reported_recently(server: MinecraftServer, now: datetime | None = None) -> bool:
    if server.reported_at is None:
        return False
    at = server.reported_at
    at = at if at.tzinfo else at.replace(tzinfo=UTC)
    return (now or datetime.now(UTC)) - at < REPORT_FRESH


async def measure(server: MinecraftServer) -> MinecraftSample | None:
    minute = current_minute() // EVERY_MINUTES * EVERY_MINUTES
    if reported_recently(server):
        return MinecraftSample(
            server_id=server.id,
            minute=minute,
            online=True,
            players=server.reported_players or 0,
            max_players=server.reported_max_players or 0,
        )
    if not server.address:
        return None
    try:
        status = await ping(server.address)
    except PingError:
        await asyncio.sleep(3)  # one lost packet isn't an outage
        try:
            status = await ping(server.address)
        except PingError as error:
            logger.info("minecraft_offline", extra={"server": server.key, "error": str(error)})
            return MinecraftSample(
                server_id=server.id, minute=minute, online=False, players=0, max_players=0
            )
    return MinecraftSample(
        server_id=server.id,
        minute=minute,
        online=True,
        players=status.players,
        max_players=status.max_players,
    )


async def sample_all(session_factory: Any) -> int:
    async with session_factory() as db:
        servers = list(
            await db.scalars(select(MinecraftServer).where(MinecraftServer.monitored.is_(True)))
        )
    samples = [
        sample
        for sample in await asyncio.gather(*(measure(server) for server in servers))
        if sample is not None
    ]
    saved = 0
    for sample in samples:
        async with session_factory() as db:
            db.add(sample)
            try:
                await db.commit()
                saved += 1
            except IntegrityError:
                await db.rollback()  # measured already (another process, or a restart)
    return saved


async def purge(db: AsyncSession) -> None:
    oldest = current_minute() - KEPT_DAYS * MINUTES_PER_DAY
    await db.execute(delete(MinecraftSample).where(MinecraftSample.minute < oldest))


async def latest(db: AsyncSession, server_id: str) -> MinecraftSample | None:
    """The last sample, if it's recent enough to say anything about now."""
    return await db.scalar(
        select(MinecraftSample)
        .where(
            MinecraftSample.server_id == server_id,
            MinecraftSample.minute >= current_minute() - 3 * EVERY_MINUTES,
        )
        .order_by(MinecraftSample.minute.desc())
        .limit(1)
    )


async def history(db: AsyncSession, server_id: str, span: Range) -> History:
    start = current_minute() - span.minutes
    recent = (MinecraftSample.server_id == server_id, MinecraftSample.minute >= start)
    up = case((MinecraftSample.online.is_(True), 1), else_=0)
    bucket = (MinecraftSample.minute - MinecraftSample.minute % span.bucket).label("bucket")
    rows = (
        await db.execute(
            select(
                bucket,
                func.count().label("samples"),
                func.sum(up).label("up"),
                func.sum(MinecraftSample.players).label("players"),
                func.max(MinecraftSample.players).label("peak"),
            )
            .where(*recent)
            .group_by(bucket)
            .order_by(bucket)
        )
    ).all()
    if not rows:
        return History([], None, None, None, None, None)
    samples = sum(row.samples for row in rows)
    online = sum(int(row.up) for row in rows)
    players = sum(int(row.players) for row in rows)
    peak = await db.scalar(
        select(MinecraftSample)
        .where(*recent)
        .order_by(MinecraftSample.players.desc(), MinecraftSample.minute.desc())
        .limit(1)
    )
    first = await db.scalar(
        select(func.min(MinecraftSample.minute)).where(MinecraftSample.server_id == server_id)
    )
    return History(
        points=[
            Point(
                at=at_minute(row.bucket),
                # People on while it was up: an outage shows as downtime, not as fewer players.
                average=round(int(row.players) / int(row.up), 2) if row.up else 0.0,
                peak=row.peak,
                uptime=round(int(row.up) / row.samples, 4),
            )
            for row in rows
        ],
        uptime=online / samples,
        average=round(players / online, 2) if online else 0.0,
        peak=peak.players if peak else None,
        peak_at=at_minute(peak.minute) if peak and peak.players else None,
        since=at_minute(first) if first is not None else None,
    )


async def run(session_factory: Any) -> None:
    """Sample on every fifth minute of the clock, and look up a few skins in between."""
    from app.services import error_tracking

    while True:
        interval = EVERY_MINUTES * 60
        await asyncio.sleep(interval - time.time() % interval)
        try:
            await sample_all(session_factory)
            await skins.refresh_due(session_factory)
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.exception("minecraft_monitor_error")
            await error_tracking.capture(session_factory, error, task="minecraft")
