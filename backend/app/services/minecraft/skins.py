"""Players' skins, for the faces next to their names.

Only the skin's id on Mojang's texture server is kept. Looked up from Mojang's session server a
few players at a time, since it allows few requests.
"""

from __future__ import annotations

import base64
import json
import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import or_, select

from app.db.models import MinecraftPlayer
from app.services.project_stats import TIMEOUT, USER_AGENT

logger = logging.getLogger("hungernet.api")

PER_PASS = 25
RECHECK = timedelta(days=3)
_TEXTURE = re.compile(r"^https?://textures\.minecraft\.net/texture/([0-9a-f]{40,80})$")


def skin_of(profile: Any) -> str | None:
    """The skin id in a session-server profile."""
    try:
        for item in profile["properties"]:
            if item["name"] == "textures":
                textures = json.loads(base64.b64decode(item["value"]))["textures"]
                match = _TEXTURE.match(textures["SKIN"]["url"])
                return match.group(1) if match else None
    except (KeyError, TypeError, ValueError):
        pass
    return None


async def refresh_due(session_factory: Any) -> int:
    now = datetime.now(UTC)
    async with session_factory() as db:
        players = list(
            await db.scalars(
                select(MinecraftPlayer)
                .where(
                    MinecraftPlayer.edition == "java",
                    MinecraftPlayer.hidden.is_(False),
                    or_(
                        MinecraftPlayer.skin_checked_at.is_(None),
                        MinecraftPlayer.skin_checked_at < now - RECHECK,
                    ),
                )
                .order_by(MinecraftPlayer.skin_checked_at.asc().nulls_first())
                .limit(PER_PASS)
            )
        )
        if not players:
            return 0
        async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            for player in players:
                try:
                    response = await client.get(
                        "https://sessionserver.mojang.com/session/minecraft/profile/"
                        + player.uuid.replace("-", "")
                    )
                except httpx.HTTPError:
                    break
                if response.status_code == 429:
                    break  # the rest next time
                if response.status_code == 200:
                    try:
                        player.skin = skin_of(response.json())
                    except ValueError:
                        pass
                player.skin_checked_at = now
        await db.commit()
        return len(players)
