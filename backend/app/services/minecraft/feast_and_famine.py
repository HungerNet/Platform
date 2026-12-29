"""Feast & Famine's link: a server's own mod keeps its site up to date with its configuration."""

from __future__ import annotations

import logging
import secrets
from datetime import UTC, datetime

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_token
from app.db.models import FeastAndFamineLink, MinecraftServer
from app.schemas.feast_and_famine import (
    FafSnapshot,
    FeastAndFamineLinkInfo,
    FeastAndFamineResponse,
)
from app.services.minecraft.monitor import REPORT_FRESH
from app.services.minecraft.players import aware

logger = logging.getLogger("hungernet.api")

TOKEN_PREFIX = "hnff_"
PARTS = ("timings", "drops", "creatures", "world")


async def replace_token(db: AsyncSession, server: MinecraftServer) -> str:
    """Link the server, or give it a new token (the caller commits). The old one stops working."""
    token = TOKEN_PREFIX + secrets.token_urlsafe(32)
    link = await db.get(FeastAndFamineLink, server.id)
    if link is None:
        link = FeastAndFamineLink(server_id=server.id)
        db.add(link)
    link.token_hash = hash_token(token)
    link.token_created_at = datetime.now(UTC)
    return token


async def link_for_token(db: AsyncSession, token: str) -> FeastAndFamineLink | None:
    if not token.startswith(TOKEN_PREFIX):
        return None
    return await db.scalar(
        select(FeastAndFamineLink).where(FeastAndFamineLink.token_hash == hash_token(token))
    )


def is_live(link: FeastAndFamineLink) -> bool:
    return (
        link.reported_at is not None and datetime.now(UTC) - aware(link.reported_at) < REPORT_FRESH
    )


def _snapshot(link: FeastAndFamineLink) -> FafSnapshot | None:
    if link.snapshot is None:
        return None
    try:
        return FafSnapshot.model_validate(link.snapshot)
    except ValidationError:
        # Stored by an earlier version of the platform; the server sends it again within a minute.
        logger.warning("Ignored an old Feast & Famine snapshot of server %s", link.server_id)
        return None


async def shown(db: AsyncSession, server: MinecraftServer) -> FeastAndFamineResponse:
    link = await db.get(FeastAndFamineLink, server.id)
    if link is None:
        return FeastAndFamineResponse()
    snapshot = _snapshot(link)
    if snapshot is None:
        return FeastAndFamineResponse(linked=True)
    live = is_live(link)
    return FeastAndFamineResponse(
        linked=True,
        live=live,
        reported_at=link.reported_at,
        mod_version=snapshot.mod_version,
        states=snapshot.states,
        timings=snapshot.timings,
        drops=snapshot.drops,
        creatures=snapshot.creatures,
        world=snapshot.world if live else None,
    )


async def info(db: AsyncSession, server: MinecraftServer) -> FeastAndFamineLinkInfo | None:
    link = await db.get(FeastAndFamineLink, server.id)
    if link is None:
        return None
    snapshot = _snapshot(link)
    return FeastAndFamineLinkInfo(
        token_created_at=link.token_created_at,
        reported_at=link.reported_at,
        live=is_live(link),
        mod_version=snapshot.mod_version if snapshot else None,
        minecraft_version=snapshot.minecraft_version if snapshot else None,
        platform=snapshot.platform if snapshot else None,
        shares=[part for part in PARTS if snapshot and getattr(snapshot, part) is not None],
    )
