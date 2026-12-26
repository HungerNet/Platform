"""Players: what the server's mod reports about them, and linking accounts.

The mod signs in with the server's token (``servers.token_hash``) and calls ``/minecraft/bridge``.
It vouches for who a player is: it asks for a link code on behalf of the player who typed
``/link``, and whoever enters that code on the account site gets the player linked.
"""

from __future__ import annotations

import secrets
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from urllib.parse import quote, urlencode

from sqlalchemy import ColumnElement, and_, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_token, keyed_hash
from app.db.models import (
    Identity,
    MinecraftDay,
    MinecraftLinkCode,
    MinecraftMilestone,
    MinecraftPlayer,
    MinecraftServer,
    MinecraftStats,
    MinecraftWin,
    User,
)
from app.schemas.minecraft import BridgePlayer
from app.services import inbox
from app.services.minecraft import milestones
from app.services.minecraft.milestones import Milestone
from app.services.minecraft.rankings import BOARDS, TOTALS

CODE_LIFETIME = timedelta(minutes=10)
MAX_LINKED = 5
# No 0/O, 1/I/L or vowels: easy to read off a screen, and no accidental words.
_ALPHABET = "BCDFGHJKMNPQRSTVWXZ23456789"
CODE_LENGTH = 8
_CODE_PURPOSE = "minecraft-link"
_TOKEN_PREFIX = "hnmc_"
_BOT_TOKEN_PREFIX = "hnmb_"
_DAY = 24 * 3600
# A server is asked for a player's statistics this long. It may not have any.
_RESEND_FOR = timedelta(days=7)
_RESEND_AT_ONCE = 100


# Servers and tokens --------------------------------------------------------------------------


def new_server_token() -> str:
    return _TOKEN_PREFIX + secrets.token_urlsafe(32)


async def server_for_token(db: AsyncSession, token: str) -> MinecraftServer | None:
    if not token.startswith(_TOKEN_PREFIX):
        return None
    return await db.scalar(
        select(MinecraftServer).where(MinecraftServer.token_hash == hash_token(token))
    )


def new_bot_token() -> str:
    return _BOT_TOKEN_PREFIX + secrets.token_urlsafe(32)


async def server_for_bot(db: AsyncSession, token: str) -> MinecraftServer | None:
    if not token.startswith(_BOT_TOKEN_PREFIX):
        return None
    return await db.scalar(
        select(MinecraftServer).where(MinecraftServer.bot_token_hash == hash_token(token))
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


def aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


@dataclass(frozen=True)
class Recorded:
    accepted: int
    milestones: list[tuple[MinecraftPlayer, Milestone]]
    """What players just reached, to announce in the game."""


@dataclass(frozen=True)
class _Update:
    player: MinecraftPlayer
    row: MinecraftStats
    """With the new totals."""
    before: dict[str, int | None]
    """The totals of the last report, by column. ``None`` for one the mod didn't send yet."""
    at: datetime | None
    """When the difference was played. ``None`` when nobody knows."""


def _is_dated(report: BridgePlayer, last_seen: datetime, row: MinecraftStats | None) -> bool:
    """Whether what's new in ``report`` was played on the day of ``last_seen``.

    Not when it's more than a day's play at once: the mod was away for a while. Nor for somebody
    new to us with years behind them. That counts toward the totals, but not toward a week.
    """
    if row is not None:
        return report.stats.play_seconds - row.play_seconds <= _DAY
    if report.first_seen is None:
        return False
    stay = (last_seen - aware(report.first_seen)).total_seconds()
    return 0 <= stay <= _DAY and report.stats.play_seconds <= stay + 600


async def record(
    db: AsyncSession, server: MinecraftServer, reports: Iterable[BridgePlayer]
) -> Recorded:
    """Take in a batch from the mod (the caller commits). Hidden players are skipped."""
    by_uuid = {str(report.uuid): report for report in reports}
    if not by_uuid:
        return Recorded(0, [])
    # One report at a time: a repeated one must see the first one's totals, or it counts twice.
    await db.execute(
        select(MinecraftServer.id).where(MinecraftServer.id == server.id).with_for_update()
    )
    known = {
        player.uuid: player
        # Locked, so that nobody is hidden while their statistics are being stored.
        for player in await db.scalars(
            select(MinecraftPlayer)
            .where(MinecraftPlayer.uuid.in_(by_uuid))
            .order_by(MinecraftPlayer.uuid)
            .with_for_update(of=MinecraftPlayer)
            .execution_options(populate_existing=True)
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
    updates: list[_Update] = []
    for uuid, report in by_uuid.items():
        player = known.get(uuid)
        if player is not None and player.hidden:
            continue
        if player is None:
            player = MinecraftPlayer(uuid=uuid, edition=edition_of(uuid), hidden=False)
            db.add(player)
        player.name, player.name_lower = report.name, report.name.lower()
        last_seen = min(aware(report.last_seen), now)
        row = stats.get(uuid)
        at = last_seen if _is_dated(report, last_seen, row) else None
        before = {b.column: getattr(row, b.column) if row else 0 for b in TOTALS.values()}
        if row is None:
            first_seen = min(aware(report.first_seen or last_seen), last_seen)
            row = MinecraftStats(server_id=server.id, player=player, first_seen=first_seen)
            db.add(row)
        row.last_seen = max(last_seen, aware(row.last_seen)) if row.last_seen else last_seen
        # As they are now, not increments: the world was reset if a total went down.
        for board in BOARDS.values():
            value = getattr(report.stats, board.column)
            if value is not None:  # an older mod doesn't send all of them
                setattr(row, board.column, value)
        row.details = report.stats.details()
        updates.append(_Update(player, row, before, at))
    await db.flush()
    await _add_to_days(db, server, updates)
    return Recorded(len(updates), await _reach_milestones(db, server, updates))


async def _add_to_days(
    db: AsyncSession, server: MinecraftServer, updates: Iterable[_Update]
) -> None:
    gains: dict[tuple[date, str], dict[str, int]] = {}
    for update in updates:
        gained = {
            column: getattr(update.row, column) - value
            for column, value in update.before.items()
            if value is not None and (getattr(update.row, column) or 0) > value
        }
        if update.at is not None and gained:
            gains[(update.at.astimezone(UTC).date(), update.player.uuid)] = gained
    if not gains:
        return
    days = {
        (row.day, row.player_uuid): row
        for row in await db.scalars(
            select(MinecraftDay).where(
                MinecraftDay.server_id == server.id,
                MinecraftDay.day.in_({day for day, _ in gains}),
                MinecraftDay.player_uuid.in_({uuid for _, uuid in gains}),
            )
        )
    }
    for (day, uuid), gained in gains.items():
        row = days.get((day, uuid))
        if row is None:
            row = MinecraftDay(server_id=server.id, day=day, player_uuid=uuid)
            db.add(row)
        for board in TOTALS.values():
            total = (getattr(row, board.column) or 0) + gained.get(board.column, 0)
            setattr(row, board.column, total)


async def _reach_milestones(
    db: AsyncSession, server: MinecraftServer, updates: list[_Update]
) -> list[tuple[MinecraftPlayer, Milestone]]:
    had = await milestones.stored(db, server.id, [update.player.uuid for update in updates])
    news = [
        (update.player, milestone)
        for update in updates
        for milestone in milestones.reach(
            db, update.row, before=update.before, had=had[update.player.uuid], at=update.at
        )
    ]
    reached: dict[str, tuple[MinecraftPlayer, list[str]]] = {}
    for player, milestone in news:
        reached.setdefault(player.uuid, (player, []))[1].append(
            f"{player.name} reached {milestone.title}"
        )
    for player, titles in reached.values():
        await inbox.announce_player(
            db, player, titles, body=f"On {server.name}.", url=page_url(server, player.name)
        )
    return news


def page_url(server: MinecraftServer, name: str) -> str | None:
    """The player's page on the server's site."""
    return f"{server.website_url}/player/{quote(name)}" if server.website_url else None


def board_url(server: MinecraftServer, board: str, period: str) -> str | None:
    """The leaderboard on the server's site."""
    if not server.website_url:
        return None
    return f"{server.website_url}/leaderboards?{urlencode({'board': board, 'period': period})}"


async def set_hidden(db: AsyncSession, player: MinecraftPlayer, hidden: bool) -> None:
    """Hiding erases the player's statistics; the mod sends them again once they're back."""
    await db.refresh(player, attribute_names=["hidden"], with_for_update=True)
    if player.hidden != hidden:
        player.shown_at = None if hidden else datetime.now(UTC)
    player.hidden = hidden
    if hidden:
        for model in (MinecraftStats, MinecraftDay, MinecraftMilestone, MinecraftWin):
            await db.execute(delete(model).where(model.player_uuid == player.uuid))


async def to_resend(db: AsyncSession, server: MinecraftServer) -> list[str]:
    """Players who were hidden and aren't anymore, whose statistics ``server`` still has to send."""
    rows = await db.scalars(
        select(MinecraftPlayer.uuid)
        .where(
            MinecraftPlayer.hidden.is_(False),
            MinecraftPlayer.shown_at > datetime.now(UTC) - _RESEND_FOR,
            ~select(MinecraftStats.player_uuid)
            .where(
                MinecraftStats.server_id == server.id,
                MinecraftStats.player_uuid == MinecraftPlayer.uuid,
            )
            .exists(),
        )
        .order_by(MinecraftPlayer.shown_at.desc())
        .limit(_RESEND_AT_ONCE)
    )
    return list(rows)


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


async def linked_discord_ids(db: AsyncSession) -> list[str]:
    """Discord accounts of everyone who has linked a player and connected Discord."""
    rows = await db.scalars(
        select(Identity.provider_subject)
        .join(User, User.id == Identity.user_id)
        .where(
            Identity.provider == "discord",
            User.is_active.is_(True),
            select(MinecraftPlayer.uuid).where(MinecraftPlayer.user_id == User.id).exists(),
        )
        .order_by(Identity.provider_subject)
    )
    return [subject for subject in rows if subject.isascii() and subject.isdigit()]


def shows_profile() -> ColumnElement[bool]:
    """``profile_link`` as a condition, for queries that join ``User``."""
    return and_(
        MinecraftPlayer.show_on_profile.is_(True),
        User.is_active.is_(True),
        User.profile_visibility == "public",
    )


def profile_link(player: MinecraftPlayer) -> User | None:
    """The HungerNet profile to show next to a player, if they want that and it's public."""
    user = player.user
    if user is None or not player.show_on_profile:
        return None
    return user if user.is_active and user.profile_visibility == "public" else None
