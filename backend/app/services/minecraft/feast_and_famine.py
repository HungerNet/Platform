"""Feast & Famine: what a server's mod is configured to do, how its world is, and its news.

Hunger SMP Link sends all of it with the server's own token. The site shows the first two;
HungerNet Bot posts the news on Discord.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import FeastAndFamineEvent, FeastAndFamineReport, MinecraftServer
from app.schemas.feast_and_famine import (
    BotFafEvent,
    BotFafResponse,
    FafSnapshot,
    FeastAndFamineInfo,
    FeastAndFamineResponse,
)
from app.services.minecraft.monitor import REPORT_FRESH
from app.services.minecraft.players import aware

logger = logging.getLogger("hungernet.api")

EVENTS_KEPT = timedelta(days=1)
EVENTS_AT_ONCE = 50


def is_live(report: FeastAndFamineReport) -> bool:
    return datetime.now(UTC) - aware(report.reported_at) < REPORT_FRESH


def _snapshot(report: FeastAndFamineReport) -> FafSnapshot | None:
    try:
        return FafSnapshot.model_validate(report.snapshot)
    except ValidationError:
        # Stored by an earlier version of the platform; the server sends it again within a minute.
        logger.warning("Ignored an old Feast & Famine snapshot of server %s", report.server_id)
        return None


# From the server (the caller commits) ---------------------------------------------------------


async def store(db: AsyncSession, server: MinecraftServer, snapshot: FafSnapshot) -> None:
    content = snapshot.model_dump(mode="json")
    report = await db.get(FeastAndFamineReport, server.id)
    if report is None:
        report = FeastAndFamineReport(server_id=server.id, snapshot=content)
        db.add(report)
    elif report.snapshot != content:
        report.snapshot = content
    report.reported_at = datetime.now(UTC)


async def forget(db: AsyncSession, server: MinecraftServer) -> None:
    """The mod isn't on the server anymore, or isn't shared."""
    await db.execute(
        delete(FeastAndFamineReport).where(FeastAndFamineReport.server_id == server.id)
    )


async def add_events(
    db: AsyncSession, server: MinecraftServer, events: list[dict[str, Any]]
) -> None:
    """Keep what is new. The server sends news again when it didn't get the answer."""
    now = datetime.now(UTC)
    await db.execute(
        delete(FeastAndFamineEvent).where(FeastAndFamineEvent.created_at < now - EVENTS_KEPT)
    )
    known = set(
        await db.scalars(
            select(FeastAndFamineEvent.event_id).where(
                FeastAndFamineEvent.server_id == server.id,
                FeastAndFamineEvent.event_id.in_([event["event_id"] for event in events]),
            )
        )
    )
    for event in events:
        if event["event_id"] in known:
            continue
        known.add(event["event_id"])
        db.add(
            FeastAndFamineEvent(
                server_id=server.id, event_id=event["event_id"], created_at=now, body=event
            )
        )
        await db.flush()  # one by one: their ids are the order they happened in


# For its site, the admin app and the bot ------------------------------------------------------


async def shown(db: AsyncSession, server: MinecraftServer) -> FeastAndFamineResponse:
    report = await db.get(FeastAndFamineReport, server.id)
    if report is None:
        return FeastAndFamineResponse()
    snapshot = _snapshot(report)
    if snapshot is None:
        return FeastAndFamineResponse(installed=True)
    live = is_live(report)
    return FeastAndFamineResponse(
        installed=True,
        live=live,
        reported_at=report.reported_at,
        mod_version=snapshot.mod_version,
        states=snapshot.states,
        timings=snapshot.timings,
        drops=snapshot.drops,
        creatures=snapshot.creatures,
        world=snapshot.world if live else None,
    )


async def info(db: AsyncSession, server: MinecraftServer) -> FeastAndFamineInfo | None:
    report = await db.get(FeastAndFamineReport, server.id)
    if report is None:
        return None
    snapshot = _snapshot(report)
    return FeastAndFamineInfo(
        reported_at=report.reported_at,
        live=is_live(report),
        mod_version=snapshot.mod_version if snapshot else None,
    )


async def for_bot(db: AsyncSession, server: MinecraftServer, after: int | None) -> BotFafResponse:
    """The world now, and the news after ``after``. Without it only where the news is at."""
    now = await shown(db, server)
    mine = FeastAndFamineEvent.server_id == server.id
    events: list[FeastAndFamineEvent] = []
    if after is None:
        last = await db.scalar(select(func.max(FeastAndFamineEvent.id)).where(mine)) or 0
    else:
        events = list(
            await db.scalars(
                select(FeastAndFamineEvent)
                .where(mine, FeastAndFamineEvent.id > after)
                .order_by(FeastAndFamineEvent.id)
                .limit(EVENTS_AT_ONCE)
            )
        )
        last = events[-1].id if events else after
    return BotFafResponse(
        installed=now.installed,
        live=now.live,
        states=now.states,
        world=now.world,
        last=last,
        events=[
            BotFafEvent(id=event.id, at=aware(event.created_at), data=event.body)
            for event in events
        ],
    )
