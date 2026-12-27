"""What is ranked, over all time and by calendar week and month.

All-time boards sort the totals in ``minecraft_stats``. Weeks and months add up
``minecraft_days``, which ``players.record`` fills with what each report adds to a player's
totals. Days are UTC and weeks start on Monday, for every visitor alike.

A ``current`` board ranks what players have right now instead, which goes down as well as up. It
has no weeks and months, and so no winners, and no milestones.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import Select, delete, func, literal, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import MinecraftDay, MinecraftPlayer, MinecraftStats

DAYS_KEPT = 400


@dataclass(frozen=True)
class Board:
    key: str
    column: str
    label: str
    unit: str
    """How to show the value: ``duration`` (seconds), ``distance`` (centimetres), ``levels``
    (hundredths of one), ``count``."""
    group: str
    """The heading it's under."""
    current: bool = False
    minimum: int = 1
    """Nobody is ranked for less."""

    def total(self, row: MinecraftStats) -> int:
        """All a player has. Zero too when the mod hasn't reported it yet."""
        return getattr(row, self.column) or 0


# In the order the site shows them: the most important group first, and in it the most important
# board. Boards of one group stay together.
_ACTIVITY, _COMBAT, _RESOURCES = "Activity", "Combat", "Resources"
BOARDS = {
    board.key: board
    for board in (
        Board("playtime", "play_seconds", "Time played", "duration", _ACTIVITY),
        Board("distance", "distance_cm", "Distance travelled", "distance", _ACTIVITY),
        Board(
            "xp",
            "xp_centilevels",
            "Current XP",
            "levels",
            _ACTIVITY,
            current=True,
            minimum=30 * 100,
        ),
        Board("player-kills", "player_kills", "Player kills", "count", _COMBAT),
        Board("mob-kills", "mob_kills", "Mob kills", "count", _COMBAT),
        Board("deaths", "deaths", "Deaths", "count", _COMBAT),
        Board("blocks-mined", "blocks_mined", "Blocks mined", "count", _RESOURCES),
        Board("villager-trades", "villager_trades", "Villager trades", "count", _RESOURCES),
    )
}
TOTALS = {key: board for key, board in BOARDS.items() if not board.current}
"""Those that only go up, so what a player adds in a week can be counted."""


# Weeks and months ----------------------------------------------------------------------------


@dataclass(frozen=True)
class Period:
    kind: str
    start: date
    end: date
    """The last day of it."""

    @property
    def before(self) -> date:
        """A day in the period before this one."""
        return self.start - timedelta(days=1)

    @property
    def after(self) -> date:
        return self.end + timedelta(days=1)


def today() -> date:
    return datetime.now(UTC).date()


def period(kind: str, day: date) -> Period:
    """The week or month ``day`` is in."""
    if kind == "week":
        monday = day - timedelta(days=day.weekday())
        return Period(kind, monday, monday + timedelta(days=6))
    first = day.replace(day=1)
    following = (first + timedelta(days=31)).replace(day=1)
    return Period(kind, first, following - timedelta(days=1))


async def first_day(db: AsyncSession, server_id: str) -> date | None:
    """When counting by day started. ``None`` before anybody played."""
    return await db.scalar(
        select(func.min(MinecraftDay.day)).where(MinecraftDay.server_id == server_id)
    )


async def purge(db: AsyncSession) -> None:
    await db.execute(
        delete(MinecraftDay).where(MinecraftDay.day < today() - timedelta(days=DAYS_KEPT))
    )


# Leaderboards --------------------------------------------------------------------------------


@dataclass(frozen=True)
class Entry:
    rank: int
    """The same for equal values."""
    value: int
    player: MinecraftPlayer


def _values(server_id: str, board: Board, span: Period | None) -> Select[str, Any]:
    """Everyone on ``board`` with their value. Nobody is ranked for too little, or hidden.

    ``span`` is only for ``TOTALS``."""
    shown = MinecraftPlayer.hidden.is_(False)
    if span is None:
        column = getattr(MinecraftStats, board.column)
        return (
            select(MinecraftStats.player_uuid, column.label("value"))
            .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid)
            .where(MinecraftStats.server_id == server_id, column >= board.minimum, shown)
        )
    total = func.sum(getattr(MinecraftDay, board.column))
    return (
        select(MinecraftDay.player_uuid, total.label("value"))
        .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftDay.player_uuid)
        .where(
            shown,
            MinecraftDay.server_id == server_id,
            MinecraftDay.day >= span.start,
            MinecraftDay.day <= span.end,
        )
        .group_by(MinecraftDay.player_uuid)
        .having(total > 0)
    )


async def leaderboard(
    db: AsyncSession,
    server_id: str,
    board: Board,
    span: Period | None = None,
    *,
    limit: int,
    offset: int = 0,
) -> tuple[list[Entry], int]:
    """A page of ``board``, highest first, and how many players are on it."""
    values = _values(server_id, board, span).subquery()
    total = await db.scalar(select(func.count()).select_from(values)) or 0
    rank = func.rank().over(order_by=values.c.value.desc())
    ranked = select(values.c.player_uuid, values.c.value, rank.label("rank")).subquery()
    rows = await db.execute(
        select(ranked.c.rank, ranked.c.value, MinecraftPlayer)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == ranked.c.player_uuid)
        .order_by(ranked.c.rank, ranked.c.player_uuid)
        .offset(offset)
        .limit(limit)
    )
    return [Entry(row[0], int(row[1]), row[2]) for row in rows], total


async def leaders(
    db: AsyncSession, server_id: str, span: Period | None, limit: int
) -> dict[str, list[Entry]]:
    """The first few of every board, by its key. ``current`` boards ignore ``span``."""
    parts = []
    for board in BOARDS.values():
        values = _values(server_id, board, None if board.current else span).subquery()
        highest = values.c.value.desc()
        ranked = select(
            values.c.player_uuid,
            values.c.value,
            func.rank().over(order_by=highest).label("rank"),
            func.row_number().over(order_by=(highest, values.c.player_uuid)).label("position"),
        ).subquery()
        parts.append(
            select(literal(board.key).label("board"), ranked).where(ranked.c.position <= limit)
        )
    first = union_all(*parts).subquery()
    rows = await db.execute(
        select(first.c.board, first.c.rank, first.c.value, MinecraftPlayer)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == first.c.player_uuid)
        .order_by(first.c.position)
    )
    found: dict[str, list[Entry]] = {key: [] for key in BOARDS}
    for row in rows:
        found[row[0]].append(Entry(row[1], int(row[2]), row[3]))
    return found


async def rank(db: AsyncSession, row: MinecraftStats, board: Board) -> int | None:
    """The player's place, of all time or right now. ``None`` when they aren't on the board."""
    value = board.total(row)
    if value < board.minimum:
        return None
    ahead = await db.scalar(
        select(func.count())
        .select_from(MinecraftStats)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid)
        .where(
            MinecraftPlayer.hidden.is_(False),
            MinecraftStats.server_id == row.server_id,
            getattr(MinecraftStats, board.column) > value,
        )
    )
    return (ahead or 0) + 1


async def gained(db: AsyncSession, row: MinecraftStats, span: Period) -> dict[str, int]:
    """What one player added in ``span``, by board."""
    sums = await db.execute(
        select(
            *(func.sum(getattr(MinecraftDay, b.column)).label(b.column) for b in TOTALS.values())
        ).where(
            MinecraftDay.server_id == row.server_id,
            MinecraftDay.player_uuid == row.player_uuid,
            MinecraftDay.day >= span.start,
            MinecraftDay.day <= span.end,
        )
    )
    found = sums.mappings().one()
    return {board.key: int(found[board.column] or 0) for board in TOTALS.values()}
