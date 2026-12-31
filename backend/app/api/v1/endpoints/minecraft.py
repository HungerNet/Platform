"""Minecraft servers and players.

Public
  GET /minecraft/servers/{key}                      status now, and what's ranked
  GET /minecraft/servers/{key}/history?range=       player counts and uptime (24h 7d 30d 90d 1y)
  GET /minecraft/servers/{key}/leaderboards         the first few of every one; same ?period=&date=
  GET /minecraft/servers/{key}/leaderboards/{board} highest first; ?period=week|month&date=
  GET /minecraft/servers/{key}/winners/{board}      who won each ?period=week|month
  GET /minecraft/servers/{key}/milestones           what players reached lately
  GET /minecraft/servers/{key}/feast-and-famine     its Feast & Famine configuration and world
  GET /minecraft/servers/{key}/players?q=           find a player by the start of their name,
                                                    or of their HungerNet username
  GET /minecraft/servers/{key}/players/{player}     one player, by name or UUID
  GET /minecraft/servers/{key}/users/{username}     the player of a HungerNet account

Signed in
  POST   /users/me/minecraft/check                  whose code is this?
  POST   /users/me/minecraft                        link that player
  GET    /users/me/minecraft                        your players
  PATCH|DELETE /users/me/minecraft/{uuid}           what's shown · unlink

The server's mod (``Authorization: Bearer hnmc_…``)
  POST   /minecraft/bridge/report                   who's on, and changed statistics
  POST   /minecraft/bridge/link-codes               a code for a player who typed /link
  GET    /minecraft/bridge/players/{uuid}           linked? hidden?
  PUT    /minecraft/bridge/players/{uuid}/privacy   hide or show
  DELETE /minecraft/bridge/players/{uuid}/link      unlink
  POST   /minecraft/bridge/feast-and-famine         its Feast & Famine configuration and world
  POST   /minecraft/bridge/feast-and-famine/events  and what happened there

HungerNet Bot (``Authorization: Bearer hnmb_…``)
  GET    /minecraft/bot/links                       Discord accounts with a linked player
  GET    /minecraft/bot/leaderboards/{board}        the top of one, for /<server> top
  GET    /minecraft/bot/feast-and-famine?after=     its world, and the news after that id
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import APPLICATIONS
from app.core.deps import bearer_scheme, get_current_user, get_db, require_csrf
from app.db.models import (
    AuditEvent,
    MinecraftPlayer,
    MinecraftServer,
    MinecraftStats,
    User,
)
from app.db.session import lock_row
from app.schemas.feast_and_famine import (
    BotFafResponse,
    FafAccepted,
    FafEvents,
    FafSnapshot,
    FeastAndFamineResponse,
)
from app.schemas.minecraft import (
    BoardInfo,
    BoardLeaders,
    BotLeaderboardEntry,
    BotLeaderboardResponse,
    BotLinksResponse,
    BridgeLinkRequest,
    BridgeLinkResponse,
    BridgeMilestone,
    BridgePlayerState,
    BridgePrivacyRequest,
    BridgeReport,
    BridgeReportResponse,
    HistoryPoint,
    HistoryResponse,
    LeaderboardEntry,
    LeaderboardResponse,
    LeadersResponse,
    LinkCodeRequest,
    LinkedPlayer,
    LinkedPlayerUpdate,
    LinkPreview,
    LinkRequest,
    PastWinner,
    PeriodInfo,
    PlayerMilestone,
    PlayerResponse,
    PlayerStat,
    PlayerSummary,
    PlayerWins,
    RecentMilestone,
    ServerResponse,
)
from app.services import inbox, throttle
from app.services.hungerapi import privacy
from app.services.minecraft import feast_and_famine, milestones, monitor, players, rankings, winners
from app.services.profile_service import person

router = APIRouter(tags=["minecraft"])
mutation = [Depends(require_csrf)]

CODES_PER_10_MINUTES = 5
BOT_SILENT_AFTER = timedelta(days=1)


# Public --------------------------------------------------------------------------------------


async def _server(db: AsyncSession, key: str) -> MinecraftServer:
    server = await db.scalar(select(MinecraftServer).where(MinecraftServer.key == key.lower()))
    if server is None:
        raise HTTPException(status_code=404, detail="Server not found")
    return server


def _board(key: str) -> rankings.Board:
    board = rankings.BOARDS.get(key)
    if board is None:
        raise HTTPException(status_code=404, detail="Leaderboard not found")
    return board


def _info(board: rankings.Board) -> BoardInfo:
    return BoardInfo(
        key=board.key,
        label=board.label,
        unit=board.unit,
        group=board.group,
        current=board.current,
        minimum=board.minimum,
    )


def _summary(player: MinecraftPlayer) -> PlayerSummary:
    owner = players.profile_link(player)
    return PlayerSummary(
        uuid=player.uuid,
        name=player.name,
        edition=player.edition,
        skin=player.skin,
        profile=person(owner) if owner else None,
    )


def _entry(entry: rankings.Entry) -> LeaderboardEntry:
    return LeaderboardEntry(rank=entry.rank, value=entry.value, player=_summary(entry.player))


async def _known_players(db: AsyncSession, server_id: str) -> int:
    return (
        await db.scalar(
            select(func.count())
            .select_from(MinecraftStats)
            .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid)
            .where(MinecraftStats.server_id == server_id, MinecraftPlayer.hidden.is_(False))
        )
        or 0
    )


@router.get("/minecraft/servers/{key}", response_model=ServerResponse)
async def server_status(
    key: str, response: Response, db: AsyncSession = Depends(get_db)
) -> ServerResponse:
    server = await _server(db, key)
    result = ServerResponse(
        key=server.key,
        name=server.name,
        address=server.address,
        minecraft_version=server.minecraft_version,
        known_players=await _known_players(db, server.id),
        boards=[_info(board) for board in rankings.BOARDS.values()],
        discord_role=server.bot_seen_at is not None
        and datetime.now(UTC) - players.aware(server.bot_seen_at) < BOT_SILENT_AFTER,
    )
    if monitor.reported_recently(server):
        result.online = True
        result.players, result.max_players = server.reported_players, server.reported_max_players
    elif (sample := await monitor.latest(db, server.id)) is not None:
        result.online = sample.online
        if sample.online:
            result.players, result.max_players = sample.players, sample.max_players
    response.headers["Cache-Control"] = "public, max-age=30"
    return result


@router.get("/minecraft/servers/{key}/history", response_model=HistoryResponse)
async def server_history(
    key: str,
    response: Response,
    span: Annotated[str, Query(alias="range", pattern=f"^({'|'.join(monitor.RANGES)})$")] = "7d",
    db: AsyncSession = Depends(get_db),
) -> HistoryResponse:
    server = await _server(db, key)
    chosen = monitor.RANGES[span]
    found = await monitor.history(db, server.id, chosen)
    response.headers["Cache-Control"] = "public, max-age=120"
    return HistoryResponse(
        range=span,
        bucket_minutes=chosen.bucket,
        points=[
            HistoryPoint(at=p.at, average=p.average, peak=p.peak, uptime=p.uptime)
            for p in found.points
        ],
        uptime=found.uptime,
        average=found.average,
        peak=found.peak,
        peak_at=found.peak_at,
        since=found.since,
    )


async def _span(
    db: AsyncSession, server: MinecraftServer, kind: str, day: date | None = None
) -> tuple[rankings.Period | None, PeriodInfo | None]:
    """The week or month ``day`` (today by default) is in; nothing for all time."""
    if kind == "all":
        return None, None
    today = rankings.today()
    span = rankings.period(kind, min(day or today, today))
    first = await rankings.first_day(db, server.id)
    return span, PeriodInfo(
        kind=span.kind,
        start=span.start,
        end=span.end,
        previous=span.before if first is not None and first <= span.before else None,
        next=span.after if span.after <= today else None,
        counted_from=first if first is not None and first > span.start else None,
    )


@router.get("/minecraft/servers/{key}/leaderboards", response_model=LeadersResponse)
async def server_leaders(
    key: str,
    response: Response,
    period: Literal["all", "week", "month"] = "all",
    day: Annotated[date | None, Query(alias="date", ge=date(2020, 1, 1))] = None,
    limit: Annotated[int, Query(ge=1, le=10)] = 3,
    db: AsyncSession = Depends(get_db),
) -> LeadersResponse:
    """The first few of every leaderboard, in the order to show them."""
    server = await _server(db, key)
    span, info = await _span(db, server, period, day)
    found = await rankings.leaders(db, server.id, span, limit)
    response.headers["Cache-Control"] = "public, max-age=60"
    return LeadersResponse(
        period=info,
        boards=[
            BoardLeaders(board=_info(board), entries=[_entry(entry) for entry in found[board.key]])
            for board in rankings.BOARDS.values()
        ],
    )


@router.get("/minecraft/servers/{key}/leaderboards/{board}", response_model=LeaderboardResponse)
async def server_leaderboard(
    key: str,
    board: str,
    response: Response,
    period: Literal["all", "week", "month"] = "all",
    day: Annotated[date | None, Query(alias="date", ge=date(2020, 1, 1))] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    db: AsyncSession = Depends(get_db),
) -> LeaderboardResponse:
    """Of all time, or of the week or month that ``date`` (today by default) is in.

    A board of what players have right now has no periods, and answers without one.
    """
    server = await _server(db, key)
    chosen = _board(board)
    span, info = await _span(db, server, "all" if chosen.current else period, day)
    found, total = await rankings.leaderboard(
        db, server.id, chosen, span, limit=limit, offset=offset
    )
    response.headers["Cache-Control"] = "public, max-age=60"
    return LeaderboardResponse(
        board=_info(chosen),
        period=info,
        total=total,
        entries=[_entry(entry) for entry in found],
    )


@router.get("/minecraft/servers/{key}/winners/{board}", response_model=list[PastWinner])
async def past_winners(
    key: str,
    board: str,
    response: Response,
    period: Literal["week", "month"] = "week",
    limit: Annotated[int, Query(ge=1, le=60)] = 10,
    db: AsyncSession = Depends(get_db),
) -> list[PastWinner]:
    """Newest first. Several for one week or month if they tied."""
    server = await _server(db, key)
    found = await winners.past(db, server.id, _board(board), period, limit)
    response.headers["Cache-Control"] = "public, max-age=300"
    return [
        PastWinner(
            kind=span.kind, start=span.start, end=span.end, value=value, player=_summary(player)
        )
        for span, value, player in found
    ]


@router.get("/minecraft/servers/{key}/milestones", response_model=list[RecentMilestone])
async def recent_milestones(
    key: str,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
    db: AsyncSession = Depends(get_db),
) -> list[RecentMilestone]:
    server = await _server(db, key)
    response.headers["Cache-Control"] = "public, max-age=60"
    return [
        RecentMilestone(
            player=_summary(player), board=milestone.board, title=milestone.title, reached_at=at
        )
        for player, milestone, at in await milestones.latest(db, server.id, limit)
    ]


@router.get("/minecraft/servers/{key}/feast-and-famine", response_model=FeastAndFamineResponse)
async def server_feast_and_famine(
    key: str, response: Response, db: AsyncSession = Depends(get_db)
) -> FeastAndFamineResponse:
    """What the server's Feast & Famine is configured to do, and the state of its world."""
    result = await feast_and_famine.shown(db, await _server(db, key))
    response.headers["Cache-Control"] = "public, max-age=15"
    return result


@router.get("/minecraft/servers/{key}/players", response_model=list[PlayerSummary])
async def find_players(
    key: str,
    q: Annotated[str, Query(min_length=1, max_length=64)],
    db: AsyncSession = Depends(get_db),
) -> list[PlayerSummary]:
    server = await _server(db, key)
    needle = q.strip().lower().removeprefix("@")
    if not needle:
        return []
    rows = await db.scalars(
        select(MinecraftStats)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid)
        .outerjoin(User, User.id == MinecraftPlayer.user_id)
        .where(
            MinecraftStats.server_id == server.id,
            MinecraftPlayer.hidden.is_(False),
            or_(
                MinecraftPlayer.name_lower.startswith(needle, autoescape=True),
                and_(players.shows_profile(), User.username.startswith(needle, autoescape=True)),
            ),
        )
        .order_by(MinecraftStats.last_seen.desc())
        .limit(10)
    )
    return [_summary(row.player) for row in rows]


async def _stats_of(db: AsyncSession, server: MinecraftServer, name: str) -> MinecraftStats:
    query = select(MinecraftStats).join(
        MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid
    )
    try:
        query = query.where(MinecraftPlayer.uuid == str(UUID(name)))
    except ValueError:
        query = query.where(MinecraftPlayer.name_lower == name.lower())
    row = await db.scalar(
        query.where(MinecraftStats.server_id == server.id, MinecraftPlayer.hidden.is_(False))
        # Someone else may have had the name before.
        .order_by(MinecraftStats.last_seen.desc())
        .limit(1)
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Player not found")
    return row


@router.get("/minecraft/servers/{key}/users/{username}", response_model=PlayerSummary)
async def player_of_user(
    key: str, username: str, response: Response, db: AsyncSession = Depends(get_db)
) -> PlayerSummary:
    """The player a HungerNet account shows on its profile, or else the one with that name."""
    server = await _server(db, key)
    row = await db.scalar(
        select(MinecraftStats)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid)
        .join(User, User.id == MinecraftPlayer.user_id)
        .where(
            MinecraftStats.server_id == server.id,
            MinecraftPlayer.hidden.is_(False),
            players.shows_profile(),
            User.username == username.lower(),
        )
        .order_by(MinecraftStats.play_seconds.desc())
        .limit(1)
    )
    row = row or await _stats_of(db, server, username[:64])
    response.headers["Cache-Control"] = "public, max-age=60"
    return _summary(row.player)


@router.get("/minecraft/servers/{key}/players/{player}", response_model=PlayerResponse)
async def player_page(
    key: str, player: str, response: Response, db: AsyncSession = Depends(get_db)
) -> PlayerResponse:
    server = await _server(db, key)
    row = await _stats_of(db, server, player[:64])
    details = row.details or {}
    gained = await rankings.gained(db, row, rankings.period("week", rankings.today()))
    stored = await milestones.stored(db, server.id, [row.player_uuid])
    reached = milestones.reached(row, stored[row.player_uuid])
    stats = []
    for board in rankings.BOARDS.values():
        if board.current and getattr(row, board.column) is None:
            continue  # not reported yet, and "0 levels right now" would be wrong
        stats.append(
            PlayerStat(
                **_info(board).model_dump(),
                value=board.total(row),
                rank=await rankings.rank(db, row, board),
                this_week=gained.get(board.key, 0),
            )
        )
    response.headers["Cache-Control"] = "public, max-age=60"
    return PlayerResponse(
        **_summary(row.player).model_dump(),
        server=server.name,
        first_seen=row.first_seen,
        last_seen=row.last_seen,
        ranked_players=await _known_players(db, server.id),
        stats=stats,
        milestones=[
            PlayerMilestone(
                board=milestone.board,
                value=milestone.value,
                title=milestone.title,
                reached=(milestone.board, milestone.value) in reached,
                reached_at=reached.get((milestone.board, milestone.value)),
            )
            for steps in milestones.MILESTONES.values()
            for milestone in steps
        ],
        wins=[
            PlayerWins(
                board=won.board.key,
                label=won.board.label,
                weeks=won.weeks,
                months=won.months,
                kind=won.latest.kind,
                start=won.latest.start,
                end=won.latest.end,
            )
            for won in await winners.by_board(db, server.id, row.player_uuid)
        ],
        **{
            name: details[name]
            for name in ("jumps", "damage_dealt", "items_crafted", "top_mined", "top_killed")
            if name in details
        },
    )


# Your players --------------------------------------------------------------------------------


async def _redeemable(
    db: AsyncSession, user: User, code: str
) -> tuple[object, MinecraftPlayer, MinecraftServer]:
    """The player behind ``code``. Wrong codes count toward a lockout, so nobody can guess."""
    await throttle.ensure_not_locked("minecraft-link", user.id)
    found = await players.player_for_code(db, code)
    if found is None:
        await throttle.record_failure("minecraft-link", user.id)
        raise HTTPException(
            status_code=404,
            detail="That code is wrong or has expired. Type /link in game for a new one.",
        )
    return found


@router.post("/users/me/minecraft/check", response_model=LinkPreview, dependencies=mutation)
async def check_link_code(
    payload: LinkCodeRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LinkPreview:
    """Show whose code it is before linking, so nobody links a stranger's player by mistake."""
    _, player, server = await _redeemable(db, user, payload.code)
    return LinkPreview(
        uuid=player.uuid,
        name=player.name,
        skin=player.skin,
        server=server.name,
        moves=player.user_id is not None and player.user_id != user.id,
    )


def _audit(db: AsyncSession, user_id: str, action: str, player: MinecraftPlayer, text: str) -> None:
    db.add(
        AuditEvent(
            actor_user_id=user_id,
            action=action,
            target_type="minecraft_player",
            target_id=player.uuid,
            details=text,
        )
    )


@router.post(
    "/users/me/minecraft", response_model=LinkedPlayer, status_code=201, dependencies=mutation
)
async def link_player(
    payload: LinkRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MinecraftPlayer:
    row, player, server = await _redeemable(db, user, payload.code)
    if player.user_id != user.id:
        await lock_row(db, User, user.id)
        if len(await players.linked_players(db, user.id)) >= players.MAX_LINKED:
            raise HTTPException(
                status_code=409,
                detail=f"You can link up to {players.MAX_LINKED} Minecraft accounts",
            )
        before = await db.get(User, player.user_id) if player.user_id else None
        if before is not None:
            inbox.add(
                db,
                before,
                "minecraft_link",
                f"{player.name} is linked to another account now",
                body="Someone playing as them entered a new /link code.",
                url=f"{APPLICATIONS['account'].origin}/minecraft",
            )
        player.user_id = user.id
        player.linked_at = datetime.now(UTC)
        _audit(db, user.id, "minecraft.linked", player, f"Linked {player.name} on {server.name}")
    player.show_on_profile = payload.show_on_profile
    await db.delete(row)
    await db.commit()
    await throttle.record_success("minecraft-link", user.id)
    return player


@router.get("/users/me/minecraft", response_model=list[LinkedPlayer])
async def my_players(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[MinecraftPlayer]:
    return await players.linked_players(db, user.id)


async def _mine(db: AsyncSession, user: User, uuid: UUID) -> MinecraftPlayer:
    player = await db.get(MinecraftPlayer, str(uuid))
    if player is None or player.user_id != user.id:
        raise HTTPException(status_code=404, detail="That player isn't linked to your account")
    return player


@router.patch("/users/me/minecraft/{uuid}", response_model=LinkedPlayer, dependencies=mutation)
async def update_my_player(
    uuid: UUID,
    payload: LinkedPlayerUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MinecraftPlayer:
    player = await _mine(db, user, uuid)
    if payload.show_on_profile is not None:
        player.show_on_profile = payload.show_on_profile
    if payload.hidden is not None and payload.hidden != player.hidden:
        await players.set_hidden(db, player, payload.hidden)
    await db.commit()
    await privacy.tell(db, player)
    return player


@router.delete("/users/me/minecraft/{uuid}", status_code=204, dependencies=mutation)
async def unlink_my_player(
    uuid: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> None:
    player = await _mine(db, user, uuid)
    _audit(db, user.id, "minecraft.unlinked", player, f"Unlinked {player.name}")
    players.unlink(player)
    await db.commit()


# The mod -------------------------------------------------------------------------------------


async def bridge_server(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> MinecraftServer:
    server = await players.server_for_token(db, credentials.credentials) if credentials else None
    if server is None:
        raise HTTPException(status_code=401, detail="Unknown or replaced server token")
    return server


bridge = APIRouter(prefix="/minecraft/bridge")


@bridge.post("/report", response_model=BridgeReportResponse)
async def report(
    payload: BridgeReport,
    server: MinecraftServer = Depends(bridge_server),
    db: AsyncSession = Depends(get_db),
) -> BridgeReportResponse:
    server.reported_at = datetime.now(UTC)
    server.reported_players = payload.online
    server.reported_max_players = payload.max_players
    server.platform = payload.platform
    server.minecraft_version = payload.minecraft_version
    server.mod_version = payload.mod_version
    if payload.feast_and_famine is False:
        await feast_and_famine.forget(db, server)
    recorded = await players.record(db, server, payload.players)
    resend = await players.to_resend(db, server)
    await db.commit()
    return BridgeReportResponse(
        server=server.name,
        accepted=recorded.accepted,
        milestones=[
            BridgeMilestone(
                uuid=player.uuid,
                name=player.name,
                title=milestone.title,
                url=players.page_url(server, player.name),
            )
            for player, milestone in recorded.milestones
        ],
        resend=resend,
    )


@bridge.post("/feast-and-famine", response_model=FafAccepted)
async def report_feast_and_famine(
    payload: FafSnapshot,
    server: MinecraftServer = Depends(bridge_server),
    db: AsyncSession = Depends(get_db),
) -> FafAccepted:
    await feast_and_famine.store(db, server, payload)
    await db.commit()
    return FafAccepted(server=server.name)


@bridge.post("/feast-and-famine/events", response_model=FafAccepted)
async def feast_and_famine_events(
    payload: FafEvents,
    server: MinecraftServer = Depends(bridge_server),
    db: AsyncSession = Depends(get_db),
) -> FafAccepted:
    await feast_and_famine.add_events(db, server, payload.events)
    await db.commit()
    return FafAccepted(server=server.name)


@bridge.post("/link-codes", response_model=BridgeLinkResponse)
async def new_link_code(
    payload: BridgeLinkRequest,
    server: MinecraftServer = Depends(bridge_server),
    db: AsyncSession = Depends(get_db),
) -> BridgeLinkResponse:
    uuid = str(payload.uuid)
    if not await throttle.allow(
        "minecraft-code", uuid, limit=CODES_PER_10_MINUTES, window_seconds=600
    ):
        raise throttle.too_many_attempts(await throttle.retry_after("minecraft-code", uuid))
    player = await players.remember_player(db, uuid, payload.name)
    code = await players.issue_code(db, server, player)
    await db.commit()
    return BridgeLinkResponse(
        code=code,
        url=players.link_url(code),
        expires_seconds=int(players.CODE_LIFETIME.total_seconds()),
    )


@bridge.get("/players/{uuid}", response_model=BridgePlayerState)
async def player_state(
    uuid: UUID,
    _: MinecraftServer = Depends(bridge_server),
    db: AsyncSession = Depends(get_db),
) -> BridgePlayerState:
    player = await db.get(MinecraftPlayer, str(uuid))
    if player is None:
        return BridgePlayerState()
    return BridgePlayerState(
        hidden=player.hidden, linked_to=person(player.user) if player.user else None
    )


@bridge.put("/players/{uuid}/privacy", response_model=BridgePlayerState)
async def set_player_privacy(
    uuid: UUID,
    payload: BridgePrivacyRequest,
    _: MinecraftServer = Depends(bridge_server),
    db: AsyncSession = Depends(get_db),
) -> BridgePlayerState:
    player = await players.remember_player(db, str(uuid), payload.name)
    await players.set_hidden(db, player, payload.hidden)
    await db.commit()
    await privacy.tell(db, player)
    return BridgePlayerState(
        hidden=player.hidden, linked_to=person(player.user) if player.user else None
    )


@bridge.delete("/players/{uuid}/link", response_model=BridgePlayerState)
async def unlink_player(
    uuid: UUID,
    server: MinecraftServer = Depends(bridge_server),
    db: AsyncSession = Depends(get_db),
) -> BridgePlayerState:
    player = await db.get(MinecraftPlayer, str(uuid))
    if player is None or player.user_id is None:
        raise HTTPException(status_code=404, detail="That player isn't linked")
    _audit(
        db,
        player.user_id,
        "minecraft.unlinked",
        player,
        f"Unlinked {player.name} in game on {server.name}",
    )
    players.unlink(player)
    await db.commit()
    return BridgePlayerState(hidden=player.hidden)


# The Discord bot -----------------------------------------------------------------------------


async def bot_server(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> MinecraftServer:
    server = await players.server_for_bot(db, credentials.credentials) if credentials else None
    if server is None:
        raise HTTPException(status_code=401, detail="Unknown or replaced bot token")
    return server


@router.get("/minecraft/bot/links", response_model=BotLinksResponse)
async def discord_links(
    server: MinecraftServer = Depends(bot_server), db: AsyncSession = Depends(get_db)
) -> BotLinksResponse:
    """The Discord accounts to give the role for linked players. Nothing else about them."""
    server.bot_seen_at = datetime.now(UTC)
    result = BotLinksResponse(server=server.name, discord_ids=await players.linked_discord_ids(db))
    await db.commit()
    return result


@router.get("/minecraft/bot/feast-and-famine", response_model=BotFafResponse)
async def discord_feast_and_famine(
    after: Annotated[int | None, Query(ge=0, le=2**62)] = None,
    server: MinecraftServer = Depends(bot_server),
    db: AsyncSession = Depends(get_db),
) -> BotFafResponse:
    """The world of the server's Feast & Famine, and its news since ``after``."""
    return await feast_and_famine.for_bot(db, server, after)


@router.get("/minecraft/bot/leaderboards/{board}", response_model=BotLeaderboardResponse)
async def discord_leaderboard(
    board: str,
    period: Literal["all", "week", "month"] = "all",
    limit: Annotated[int, Query(ge=1, le=25)] = 10,
    server: MinecraftServer = Depends(bot_server),
    db: AsyncSession = Depends(get_db),
) -> BotLeaderboardResponse:
    chosen = _board(board)
    if chosen.current:
        period = "all"
    span, info = await _span(db, server, period)
    found, total = await rankings.leaderboard(db, server.id, chosen, span, limit=limit)
    return BotLeaderboardResponse(
        server=server.name,
        board=_info(chosen),
        period=info,
        total=total,
        url=players.board_url(server, chosen.key, period),
        entries=[
            BotLeaderboardEntry(
                rank=entry.rank,
                name=entry.player.name,
                value=entry.value,
                url=players.page_url(server, entry.player.name),
            )
            for entry in found
        ],
    )


router.include_router(bridge)
