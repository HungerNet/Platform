"""Minecraft servers and players.

Public
  GET /minecraft/servers/{key}                      status now, and what's ranked
  GET /minecraft/servers/{key}/history?range=       player counts and uptime (24h 7d 30d 90d 1y)
  GET /minecraft/servers/{key}/leaderboards/{board} highest first
  GET /minecraft/servers/{key}/players?q=           find a player by the start of their name
  GET /minecraft/servers/{key}/players/{player}     one player, by name or UUID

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
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import func, select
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
from app.schemas.minecraft import (
    BoardInfo,
    BridgeLinkRequest,
    BridgeLinkResponse,
    BridgePlayerState,
    BridgePrivacyRequest,
    BridgeReport,
    BridgeReportResponse,
    HistoryPoint,
    HistoryResponse,
    LeaderboardEntry,
    LeaderboardResponse,
    LinkCodeRequest,
    LinkedPlayer,
    LinkedPlayerUpdate,
    LinkPreview,
    LinkRequest,
    PlayerResponse,
    PlayerStat,
    PlayerSummary,
    ServerResponse,
)
from app.services import inbox, throttle
from app.services.minecraft import monitor, players
from app.services.profile_service import person

router = APIRouter(tags=["minecraft"])
mutation = [Depends(require_csrf)]

CODES_PER_10_MINUTES = 5


# Public --------------------------------------------------------------------------------------


async def _server(db: AsyncSession, key: str) -> MinecraftServer:
    server = await db.scalar(select(MinecraftServer).where(MinecraftServer.key == key.lower()))
    if server is None:
        raise HTTPException(status_code=404, detail="Server not found")
    return server


def _board(key: str) -> players.Board:
    board = players.BOARDS.get(key)
    if board is None:
        raise HTTPException(status_code=404, detail="Leaderboard not found")
    return board


def _info(board: players.Board) -> BoardInfo:
    return BoardInfo(key=board.key, label=board.label, unit=board.unit)


def _summary(player: MinecraftPlayer) -> PlayerSummary:
    owner = players.profile_link(player)
    return PlayerSummary(
        uuid=player.uuid,
        name=player.name,
        edition=player.edition,
        skin=player.skin,
        profile=person(owner) if owner else None,
    )


async def _known_players(db: AsyncSession, server_id: str) -> int:
    return (
        await db.scalar(
            select(func.count())
            .select_from(MinecraftStats)
            .where(MinecraftStats.server_id == server_id)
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
        boards=[_info(board) for board in players.BOARDS.values()],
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


@router.get("/minecraft/servers/{key}/leaderboards/{board}", response_model=LeaderboardResponse)
async def server_leaderboard(
    key: str,
    board: str,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
    db: AsyncSession = Depends(get_db),
) -> LeaderboardResponse:
    server = await _server(db, key)
    chosen = _board(board)
    rows, total = await players.leaderboard(db, server.id, chosen, limit=limit, offset=offset)
    entries: list[LeaderboardEntry] = []
    for position, row in enumerate(rows):
        value = getattr(row, chosen.column)
        if entries and entries[-1].value == value:
            place = entries[-1].rank
        elif position == 0:
            place = await players.rank(db, row, chosen) or 1
        else:
            place = offset + position + 1
        entries.append(LeaderboardEntry(rank=place, value=value, player=_summary(row.player)))
    response.headers["Cache-Control"] = "public, max-age=60"
    return LeaderboardResponse(board=_info(chosen), total=total, entries=entries)


@router.get("/minecraft/servers/{key}/players", response_model=list[PlayerSummary])
async def find_players(
    key: str,
    q: Annotated[str, Query(min_length=1, max_length=32)],
    db: AsyncSession = Depends(get_db),
) -> list[PlayerSummary]:
    server = await _server(db, key)
    needle = q.strip().lower()
    if not needle:
        return []
    rows = await db.scalars(
        select(MinecraftStats)
        .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid)
        .where(
            MinecraftStats.server_id == server.id,
            MinecraftPlayer.name_lower.startswith(needle, autoescape=True),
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
        query.where(MinecraftStats.server_id == server.id)
        # Someone else may have had the name before.
        .order_by(MinecraftStats.last_seen.desc())
        .limit(1)
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Player not found")
    return row


@router.get("/minecraft/servers/{key}/players/{player}", response_model=PlayerResponse)
async def player_page(
    key: str, player: str, response: Response, db: AsyncSession = Depends(get_db)
) -> PlayerResponse:
    server = await _server(db, key)
    row = await _stats_of(db, server, player[:64])
    details = row.details or {}
    stats = []
    for board in players.BOARDS.values():
        stats.append(
            PlayerStat(
                **_info(board).model_dump(),
                value=getattr(row, board.column),
                rank=await players.rank(db, row, board),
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
        if len(await players.linked_players(db, user.id)) >= players.MAX_LINKED:
            raise HTTPException(
                status_code=409,
                detail=f"You can link up to {players.MAX_LINKED} Minecraft accounts",
            )
        if player.user_id is not None:
            inbox.add(
                db,
                player.user_id,
                "minecraft",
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
    accepted = await players.record(db, server, payload.players)
    await db.commit()
    return BridgeReportResponse(server=server.name, accepted=accepted)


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


router.include_router(bridge)
