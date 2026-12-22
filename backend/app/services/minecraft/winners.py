"""Who won each week and month: first on a leaderboard when it was over.

``settle`` runs with the housekeeping and stores each winner once. They aren't looked up in
``minecraft_days`` later: those are deleted after a while, and when a winner hides their
statistics, the win is erased with them instead of going to whoever came second.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import MinecraftPlayer, MinecraftServer, MinecraftWin
from app.services import inbox
from app.services.minecraft import rankings
from app.services.minecraft.players import page_url
from app.services.minecraft.rankings import BOARDS, Board, Period

Kind = Literal["week", "month"]
KINDS: tuple[Kind, ...] = ("week", "month")
# The last reports of a day arrive after midnight, and later if the mod couldn't reach us.
SETTLE_AFTER = timedelta(hours=6)
# More people than this don't tie for anything worth winning.
MOST_WINNERS = 10


def _over(now: datetime) -> date:
    """The last day whose numbers don't change any more."""
    return (now - SETTLE_AFTER).astimezone(UTC).date() - timedelta(days=1)


async def settle(db: AsyncSession, now: datetime | None = None) -> None:
    """Store the winners of every week and month that ended since the last time, and tell them."""
    through = _over(now or datetime.now(UTC))
    due = select(MinecraftServer).where(
        or_(MinecraftServer.settled_through.is_(None), MinecraftServer.settled_through < through)
    )
    for server in await db.scalars(due.with_for_update()):
        first = await rankings.first_day(db, server.id)
        if first is None:
            continue
        start = server.settled_through + timedelta(days=1) if server.settled_through else first
        for kind in KINDS:
            span = rankings.period(kind, start)
            while span.end <= through:
                await _settle_one(db, server, span)
                span = rankings.period(kind, span.after)
        server.settled_through = through
    await db.commit()


async def _settle_one(db: AsyncSession, server: MinecraftServer, span: Period) -> None:
    won: dict[str, tuple[MinecraftPlayer, list[Board]]] = {}
    for board in BOARDS.values():
        entries, _ = await rankings.leaderboard(db, server.id, board, span, limit=MOST_WINNERS)
        for entry in entries:
            if entry.rank != 1:
                break
            db.add(
                MinecraftWin(
                    server_id=server.id,
                    kind=span.kind,
                    start=span.start,
                    board=board.key,
                    player_uuid=entry.player.uuid,
                    value=entry.value,
                )
            )
            won.setdefault(entry.player.uuid, (entry.player, []))[1].append(board)
    for player, boards in won.values():
        if player.user_id is not None:
            inbox.add(
                db,
                player.user_id,
                "minecraft",
                f"{player.name} won the {span.kind}",
                body=f"First on {server.name}, {_name(span)}: "
                + ", ".join(board.label for board in boards)
                + ".",
                url=page_url(server, player.name),
            )


def _name(span: Period) -> str:
    """ "December 2026", or "December 21 to 27" for a week."""
    if span.kind == "month":
        return f"{span.start:%B %Y}"
    end = (
        f"{span.end.day}" if span.end.month == span.start.month else f"{span.end:%B} {span.end.day}"
    )
    return f"{span.start:%B} {span.start.day} to {end}"


async def past(
    db: AsyncSession, server_id: str, board: Board, kind: str, limit: int
) -> list[tuple[Period, int, MinecraftPlayer]]:
    """The winners of a leaderboard, newest first. Several of one period if they tied."""
    rows = await db.execute(
        select(MinecraftWin, MinecraftPlayer)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftWin.player_uuid)
        .where(
            MinecraftWin.server_id == server_id,
            MinecraftWin.kind == kind,
            MinecraftWin.board == board.key,
        )
        .order_by(MinecraftWin.start.desc(), MinecraftPlayer.name_lower)
        .limit(limit)
    )
    return [(rankings.period(win.kind, win.start), win.value, player) for win, player in rows]


@dataclass(frozen=True)
class Wins:
    board: Board
    weeks: int
    months: int
    latest: Period


async def by_board(db: AsyncSession, server_id: str, player_uuid: str) -> list[Wins]:
    """What a player has won, on each leaderboard they've won."""
    found: dict[str, list[Period]] = {}
    for win in await db.scalars(
        select(MinecraftWin)
        .where(MinecraftWin.server_id == server_id, MinecraftWin.player_uuid == player_uuid)
        .order_by(MinecraftWin.start.desc())
    ):
        found.setdefault(win.board, []).append(rankings.period(win.kind, win.start))
    return [
        Wins(
            board=board,
            weeks=sum(span.kind == "week" for span in found[board.key]),
            months=sum(span.kind == "month" for span in found[board.key]),
            latest=max(found[board.key], key=lambda span: (span.end, span.kind == "month")),
        )
        for board in BOARDS.values()
        if board.key in found
    ]


async def titles(db: AsyncSession, server: MinecraftServer, player_uuid: str) -> list[Kind]:
    """Of which kinds the player won the latest one. The next winners take the title over."""
    if server.settled_through is None:
        return []
    unsettled = server.settled_through + timedelta(days=1)
    latest = {
        kind: rankings.period(kind, rankings.period(kind, unsettled).before).start for kind in KINDS
    }
    rows = await db.execute(
        select(MinecraftWin.kind, MinecraftWin.start).where(
            MinecraftWin.server_id == server.id,
            MinecraftWin.player_uuid == player_uuid,
            MinecraftWin.start.in_(latest.values()),
        )
    )
    won = {(kind, start) for kind, start in rows}
    return [kind for kind in KINDS if (kind, latest[kind]) in won]
