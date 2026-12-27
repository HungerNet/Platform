"""Players who hid themselves with ``/link hide`` stay out of the API too.

HungerBridge keeps a list of players whom tokens don't see. Hiding is told to it right away; what
didn't arrive, and whatever the server forgot, ``sync`` does with the next upkeep. Players whom
somebody else put on that list are left there.

It takes HungerBridge 5-beta.2 and an issuer with ``players.hidden`` and ``players.hide``.
"""

from __future__ import annotations

import asyncio
import logging

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import HungerApiIssuer, MinecraftPlayer
from app.services.hungerapi import access, bridge
from app.services.hungerapi.scopes import HIDING_NODES, holds

logger = logging.getLogger("hungernet.api")

# Someone waits for the answer to ``/link hide``, so the server gets this long.
PATIENCE = 3.0
AT_ONCE = 50


def can_hide(issuer: HungerApiIssuer) -> bool:
    return (
        access.works(issuer)
        and access.newer(issuer)
        and all(holds(issuer.permissions, node) for node in HIDING_NODES)
    )


async def _issuer(db: AsyncSession) -> HungerApiIssuer | None:
    return next((issuer for issuer in await access.issuers(db) if can_hide(issuer)), None)


async def _set(base: str, issuer: HungerApiIssuer, player: MinecraftPlayer) -> None:
    await bridge.set_player_hidden(
        base,
        access.credentials(issuer),
        uuid=player.uuid,
        name=player.name,
        hidden=player.hidden,
    )
    player.hidden_in_api = player.hidden


async def tell(db: AsyncSession, player: MinecraftPlayer) -> None:
    """After ``player.hidden`` was changed and committed. Never fails: ``sync`` comes later."""
    if player.hidden == player.hidden_in_api or (issuer := await _issuer(db)) is None:
        return
    base = access.bridge_url(await access.get_settings(db))
    try:
        async with asyncio.timeout(PATIENCE):
            await _set(base, issuer, player)
    except (bridge.BridgeError, TimeoutError) as error:
        logger.warning("hungerapi_hide_failed", extra={"reason": getattr(error, "reason", "slow")})
        return
    await db.commit()


async def sync(db: AsyncSession) -> None:
    """Compare the server's list with ours. Commits."""
    rows = await db.scalars(
        select(MinecraftPlayer)
        .where(or_(MinecraftPlayer.hidden.is_(True), MinecraftPlayer.hidden_in_api.is_(True)))
        .order_by(MinecraftPlayer.uuid)
        .execution_options(populate_existing=True)
    )
    players = list(rows.unique())
    if not players or (issuer := await _issuer(db)) is None:
        return
    base = access.bridge_url(await access.get_settings(db))
    try:
        there = await bridge.hidden_players(base, access.credentials(issuer))
        done = 0
        for player in players:
            if (player.uuid.lower() in there) == player.hidden:
                player.hidden_in_api = player.hidden
            elif done < AT_ONCE:
                await _set(base, issuer, player)
                done += 1
    except bridge.BridgeError as error:
        logger.warning("hungerapi_hide_failed", extra={"reason": error.reason})
    await db.commit()
