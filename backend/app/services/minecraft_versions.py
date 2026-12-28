"""Every Minecraft release, newest first, from Mojang's own list. Editors choose from it."""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

import httpx

from app.db.models import GAME_VERSION

logger = logging.getLogger("app.minecraft_versions")

URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
FRESH_FOR = timedelta(hours=6)
RETRY_AFTER = timedelta(minutes=5)

_versions: list[str] = []
_ask_again_at: datetime | None = None


async def releases() -> list[str]:
    """Empty when Mojang can't be reached and never could."""
    global _versions, _ask_again_at
    now = datetime.now(UTC)
    if _ask_again_at and now < _ask_again_at:
        return _versions
    # Before asking, so that others don't ask as well.
    _ask_again_at = now + RETRY_AFTER
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.get(URL)
            response.raise_for_status()
            found = [
                item["id"]
                for item in response.json()["versions"]
                if item["type"] == "release" and GAME_VERSION.fullmatch(item["id"])
            ]
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
        logger.warning("minecraft_versions_failed", extra={"error": str(error)})
        return _versions
    if found:
        _versions, _ask_again_at = found, now + FRESH_FOR
    return _versions
