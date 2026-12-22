"""Players: what the server's mod reports about them, linking accounts, and rankings.

The mod signs in with the server's token (``servers.token_hash``) and calls ``/minecraft/bridge``.
It vouches for who a player is: it asks for a link code on behalf of the player who typed
``/link``, and whoever enters that code on the account site gets the player linked.
"""

from __future__ import annotations

import secrets
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_token, keyed_hash
from app.db.models import (
    MinecraftLinkCode,
    MinecraftPlayer,
    MinecraftServer,
    MinecraftStats,
    User,
)
from app.schemas.minecraft import BridgePlayer

CODE_LIFETIME = timedelta(minutes=10)
MAX_LINKED = 5
# No 0/O, 1/I/L or vowels: easy to read off a screen, and no accidental words.
_ALPHABET = "BCDFGHJKMNPQRSTVWXZ23456789"
CODE_LENGTH = 8
_CODE_PURPOSE = "minecraft-link"
_TOKEN_PREFIX = "hnmc_"


@dataclass(frozen=True)
class Board:
    key: str
    column: str
    label: str
    unit: str
    """How to show the value: ``duration`` (seconds), ``distance`` (centimetres), ``count``."""


BOARDS = {
    board.key: board
    for board in (
        Board("playtime", "play_seconds", "Time played", "duration"),
        Board("player-kills", "player_kills", "Player kills", "count"),
        Board("mob-kills", "mob_kills", "Mob kills", "count"),
        Board("deaths", "deaths", "Deaths", "count"),
        Board("distance", "distance_cm", "Distance travelled", "distance"),
        Board("blocks-mined", "blocks_mined", "Blocks mined", "count"),
    )
}


# Servers and tokens --------------------------------------------------------------------------


def new_server_token() -> str:
    return _TOKEN_PREFIX + secrets.token_urlsafe(32)


async def server_for_token(db: AsyncSession, token: str) -> MinecraftServer | None:
    if not token.startswith(_TOKEN_PREFIX):
        return None
    return await db.scalar(
        select(MinecraftServer).where(MinecraftServer.token_hash == hash_token(token))
    )


# Players -------------------------------------------------------------------------------------


def edition_of(uuid: str) -> str:
    """Geyser/Floodgate gives Bedrock players UUIDs that start with 64 zero bits."""
    return "bedrock" if uuid.startswith("00000000-0000-0000-") else "java"


async def remember_player(db: AsyncSession, uuid: str, name: str) -> MinecraftPlayer:
    player = await db.get(MinecraftPlayer, uuid)
    if player is None:
        player = MinecraftPlayer(uuid=uuid, edition=edition_of(uuid), hidden=False)
        db.add(player)
    player.name, player.name_lower = name, name.lower()
    await db.flush()
    return player


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


async def record(db: AsyncSession, server: MinecraftServer, reports: Iterable[BridgePlayer]) -> int:
    """Take in a batch from the mod (the caller commits). Hidden players are skipped."""
    by_uuid = {str(report.uuid): report for report in reports}
    if not by_uuid:
        return 0
    known = {
        player.uuid: player
        for player in await db.scalars(
            select(MinecraftPlayer).where(MinecraftPlayer.uuid.in_(by_uuid))
        )
    }
    stats = {
        row.player_uuid: row
        for row in await db.scalars(
            select(MinecraftStats).where(
                MinecraftStats.server_id == server.id, MinecraftStats.player_uuid.in_(by_uuid)
            )
        )
    }
    now = datetime.now(UTC)
    taken = 0
    for uuid, report in by_uuid.items():
        player = known.get(uuid)
        if player is not None and player.hidden:
            continue
        if player is None:
            player = MinecraftPlayer(uuid=uuid, edition=edition_of(uuid), hidden=False)
            db.add(player)
        player.name, player.name_lower = report.name, report.name.lower()
        last_seen = min(_aware(report.last_seen), now)
        row = stats.get(uuid)
        if row is None:
            first_seen = min(_aware(report.first_seen or last_seen), last_seen)
            row = MinecraftStats(server_id=server.id, player=player, first_seen=first_seen)
            db.add(row)
        row.last_seen = max(last_seen, _aware(row.last_seen)) if row.last_seen else last_seen
        # Totals as they are now, not increments: the world was reset if they went down.
        for board in BOARDS.values():
            setattr(row, board.column, getattr(report.stats, board.column))
        row.details = report.stats.details()
        taken += 1
    await db.flush()
    return taken


async def set_hidden(db: AsyncSession, player: MinecraftPlayer, hidden: bool) -> None:
    """Hiding erases the player's statistics; the mod sends them again once they're back."""
    player.hidden = hidden
    if hidden:
        await db.execute(delete(MinecraftStats).where(MinecraftStats.player_uuid == player.uuid))


# Linking -------------------------------------------------------------------------------------


def normalize_code(code: str) -> str:
    return "".join(character for character in code.upper() if character.isalnum())


def _hash_code(code: str) -> str:
    return keyed_hash(normalize_code(code), _CODE_PURPOSE)


def link_url(code: str) -> str:
    """The account page with the code filled in. In the fragment: it never reaches a log."""
    return f"{settings.account_url.rstrip('/')}/minecraft#code={code}"


async def issue_code(db: AsyncSession, server: MinecraftServer, player: MinecraftPlayer) -> str:
    """A new code for ``player``, replacing any earlier one (the caller commits)."""
    await db.execute(delete(MinecraftLinkCode).where(MinecraftLinkCode.player_uuid == player.uuid))
    raw = "".join(secrets.choice(_ALPHABET) for _ in range(CODE_LENGTH))
    db.add(
        MinecraftLinkCode(
            code_hash=_hash_code(raw),
            player_uuid=player.uuid,
            server_id=server.id,
            expires_at=datetime.now(UTC) + CODE_LIFETIME,
        )
    )
    await db.flush()
    return f"{raw[:4]}-{raw[4:]}"


async def player_for_code(
    db: AsyncSession, code: str
) -> tuple[MinecraftLinkCode, MinecraftPlayer, MinecraftServer] | None:
    if len(normalize_code(code)) != CODE_LENGTH:
        return None
    row = await db.scalar(
        select(MinecraftLinkCode)
        .where(
            MinecraftLinkCode.code_hash == _hash_code(code),
            MinecraftLinkCode.expires_at > datetime.now(UTC),
        )
        .with_for_update()
    )
    if row is None:
        return None
    player = await db.get(MinecraftPlayer, row.player_uuid)
    server = await db.get(MinecraftServer, row.server_id)
    return (row, player, server) if player is not None and server is not None else None


def unlink(player: MinecraftPlayer) -> None:
    player.user_id = None
    player.linked_at = None
    player.show_on_profile = True


async def linked_players(db: AsyncSession, user_id: str) -> list[MinecraftPlayer]:
    rows = await db.scalars(
        select(MinecraftPlayer)
        .where(MinecraftPlayer.user_id == user_id)
        .order_by(MinecraftPlayer.linked_at)
    )
    return list(rows)


def profile_link(player: MinecraftPlayer) -> User | None:
    """The HungerNet profile to show next to a player, if they want that and it's public."""
    user = player.user
    if user is None or not player.show_on_profile:
        return None
    return user if user.is_active and user.profile_visibility == "public" else None


# Rankings ------------------------------------------------------------------------------------


def _ranked(server_id: str, column: str) -> tuple[ColumnElement[bool], ...]:
    return (MinecraftStats.server_id == server_id, getattr(MinecraftStats, column) > 0)


async def leaderboard(
    db: AsyncSession, server_id: str, board: Board, *, limit: int, offset: int
) -> tuple[list[MinecraftStats], int]:
    """A page of ``board``, highest first, and how many players are on it."""
    value = getattr(MinecraftStats, board.column)
    where = _ranked(server_id, board.column)
    total = await db.scalar(select(func.count()).select_from(MinecraftStats).where(*where)) or 0
    rows = await db.scalars(
        select(MinecraftStats)
        .where(*where)
        .order_by(value.desc(), MinecraftStats.player_uuid)
        .offset(offset)
        .limit(limit)
    )
    return list(rows), total


async def rank(db: AsyncSession, row: MinecraftStats, board: Board) -> int | None:
    """1 for the highest; the same place for equal values. ``None`` for zero."""
    value = getattr(row, board.column)
    if value <= 0:
        return None
    ahead = await db.scalar(
        select(func.count())
        .select_from(MinecraftStats)
        .where(
            MinecraftStats.server_id == row.server_id,
            getattr(MinecraftStats, board.column) > value,
        )
    )
    return (ahead or 0) + 1
