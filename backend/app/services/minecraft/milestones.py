"""Milestones: round numbers in a player's totals, such as 100 hours played.

``reach`` runs for every reported player. A milestone passed while the platform was watching has
a date, is announced in the game (by the mod) and put in the linked account's inbox. One passed
earlier just counts. They stay when the world, and with it the totals, starts over.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import MinecraftMilestone, MinecraftPlayer, MinecraftStats
from app.services.minecraft.rankings import BOARDS

_HOUR = 3600
_KM = 100_000


@dataclass(frozen=True)
class Milestone:
    board: str
    value: int
    title: str
    """Reads after "reached": "100 hours played"."""


def _steps(board: str, unit: int, words: str, *numbers: int) -> tuple[Milestone, ...]:
    return tuple(Milestone(board, n * unit, f"{n:,} {words}") for n in numbers)


MILESTONES: Mapping[str, tuple[Milestone, ...]] = {
    "playtime": _steps("playtime", _HOUR, "hours played", 10, 50, 100, 250, 500, 1000, 2500, 5000),
    "player-kills": _steps("player-kills", 1, "player kills", 10, 50, 100, 500, 1000),
    "mob-kills": _steps("mob-kills", 1, "mob kills", 100, 1000, 5000, 10_000, 50_000, 100_000),
    "deaths": _steps("deaths", 1, "deaths", 10, 100, 500, 1000),
    "distance": _steps("distance", _KM, "km travelled", 10, 100, 500, 1000, 5000, 10_000),
    "blocks-mined": _steps(
        "blocks-mined", 1, "blocks mined", 1000, 10_000, 50_000, 100_000, 500_000, 1_000_000
    ),
    "villager-trades": _steps(
        "villager-trades", 1, "villager trades", 100, 1000, 5000, 10_000, 50_000, 100_000
    ),
}
_BY_KEY = {(m.board, m.value): m for steps in MILESTONES.values() for m in steps}

Stored = dict[tuple[str, int], datetime | None]
"""When each milestone was reached; ``None`` when that was before anyone was counting."""


def passed(row: MinecraftStats) -> list[Milestone]:
    """The milestones the player's totals are beyond."""
    return [
        milestone
        for board, steps in MILESTONES.items()
        for milestone in steps
        if BOARDS[board].total(row) >= milestone.value
    ]


async def stored(
    db: AsyncSession, server_id: str, player_uuids: Iterable[str]
) -> dict[str, Stored]:
    uuids = list(player_uuids)
    found: dict[str, Stored] = {uuid: {} for uuid in uuids}
    for row in await db.scalars(
        select(MinecraftMilestone).where(
            MinecraftMilestone.server_id == server_id, MinecraftMilestone.player_uuid.in_(uuids)
        )
    ):
        found[row.player_uuid][(row.board, row.value)] = row.reached_at
    return found


def reach(
    db: AsyncSession,
    row: MinecraftStats,
    *,
    before: Mapping[str, int | None],
    had: Stored,
    at: datetime | None,
) -> list[Milestone]:
    """Store what ``row`` reached. ``before`` are the totals (by column) of the last report,
    ``None`` for one that wasn't reported then.

    Returns the news: the highest milestone passed on each board since then, if that happened
    at a known time (``at``).
    """
    news: dict[str, Milestone] = {}
    for milestone in passed(row):
        if (milestone.board, milestone.value) in had:
            continue
        last = before[BOARDS[milestone.board].column]
        is_new = at is not None and last is not None and last < milestone.value
        db.add(
            MinecraftMilestone(
                server_id=row.server_id,
                player_uuid=row.player_uuid,
                board=milestone.board,
                value=milestone.value,
                reached_at=at if is_new else None,
            )
        )
        if is_new:
            news[milestone.board] = milestone
    return list(news.values())


def reached(row: MinecraftStats, had: Stored) -> dict[tuple[str, int], datetime | None]:
    """Everything a player has, whether it was stored or follows from the totals."""
    return {(m.board, m.value): None for m in passed(row)} | {
        key: at for key, at in had.items() if key in _BY_KEY
    }


def highest(row: MinecraftStats, had: Stored) -> list[Milestone]:
    """The best one of each board, those furthest along first."""
    best: dict[str, tuple[int, Milestone]] = {}
    have = reached(row, had)
    for board, steps in MILESTONES.items():
        for position, milestone in enumerate(steps):
            if (board, milestone.value) in have:
                best[board] = (position, milestone)
    ordered = sorted(best.values(), key=lambda item: item[0], reverse=True)
    return [milestone for _, milestone in ordered]


async def latest(
    db: AsyncSession, server_id: str, limit: int
) -> list[tuple[MinecraftPlayer, Milestone, datetime]]:
    """What players reached lately, newest first."""
    rows = await db.execute(
        select(MinecraftMilestone, MinecraftPlayer)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftMilestone.player_uuid)
        .where(
            MinecraftMilestone.server_id == server_id,
            MinecraftMilestone.reached_at.is_not(None),
            MinecraftPlayer.hidden.is_(False),
        )
        .order_by(MinecraftMilestone.reached_at.desc(), MinecraftMilestone.value.desc())
        .limit(limit)
    )
    return [
        (player, _BY_KEY[(row.board, row.value)], row.reached_at)
        for row, player in rows
        if (row.board, row.value) in _BY_KEY and row.reached_at is not None
    ]
