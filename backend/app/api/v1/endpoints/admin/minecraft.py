"""Minecraft servers: which are watched, and the tokens their mods and the Discord bot use."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin.common import SENSITIVE, audit
from app.core.deps import get_current_user, get_db, require_permission
from app.core.security import hash_token
from app.db.models import (
    FeastAndFamineLink,
    MinecraftPlayer,
    MinecraftServer,
    MinecraftStats,
    User,
)
from app.schemas.minecraft import (
    ServerAdminResponse,
    ServerCreateRequest,
    ServerTokenResponse,
    ServerWriteRequest,
)
from app.services.minecraft import feast_and_famine
from app.services.minecraft.players import new_bot_token, new_server_token

router = APIRouter(prefix="/minecraft/servers")
MANAGE = Depends(require_permission("admin.minecraft.manage"))


async def _response(db: AsyncSession, server: MinecraftServer) -> ServerAdminResponse:
    known, linked = (
        await db.execute(
            select(func.count(), func.count(MinecraftPlayer.user_id))
            .select_from(MinecraftStats)
            .join(MinecraftPlayer, MinecraftPlayer.uuid == MinecraftStats.player_uuid)
            .where(MinecraftStats.server_id == server.id)
        )
    ).one()
    fields = ServerAdminResponse.model_fields.keys() - {
        "has_token",
        "has_bot_token",
        "known_players",
        "linked_players",
        "feast_and_famine",
    }
    return ServerAdminResponse(
        **{name: getattr(server, name) for name in fields},
        has_token=server.token_hash is not None,
        has_bot_token=server.bot_token_hash is not None,
        known_players=known,
        linked_players=linked,
        feast_and_famine=await feast_and_famine.info(db, server),
    )


async def _load(db: AsyncSession, server_id: str) -> MinecraftServer:
    server = await db.get(MinecraftServer, server_id)
    if server is None:
        raise HTTPException(status_code=404, detail="Server not found")
    return server


@router.get("", response_model=list[ServerAdminResponse], dependencies=[MANAGE])
async def list_servers(db: AsyncSession = Depends(get_db)) -> list[ServerAdminResponse]:
    rows = await db.scalars(select(MinecraftServer).order_by(MinecraftServer.name))
    return [await _response(db, server) for server in rows.all()]


@router.post(
    "",
    response_model=ServerAdminResponse,
    status_code=201,
    dependencies=[*SENSITIVE, MANAGE],
)
async def create_server(
    payload: ServerCreateRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ServerAdminResponse:
    if await db.scalar(select(MinecraftServer.id).where(MinecraftServer.key == payload.key)):
        raise HTTPException(status_code=409, detail="Another server uses that key")
    server = MinecraftServer(**payload.model_dump())
    db.add(server)
    await db.flush()
    audit(db, actor, "minecraft.server_added", "minecraft_server", server.id, server.name)
    await db.commit()
    return await _response(db, server)


@router.put(
    "/{server_id}",
    response_model=ServerAdminResponse,
    dependencies=[*SENSITIVE, MANAGE],
)
async def update_server(
    server_id: str,
    payload: ServerWriteRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ServerAdminResponse:
    server = await _load(db, server_id)
    for name, value in payload.model_dump().items():
        setattr(server, name, value)
    audit(db, actor, "minecraft.server_updated", "minecraft_server", server.id, server.name)
    await db.commit()
    return await _response(db, server)


@router.post(
    "/{server_id}/token", response_model=ServerTokenResponse, dependencies=[*SENSITIVE, MANAGE]
)
async def replace_token(
    server_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ServerTokenResponse:
    """A new token for the server's mod, shown once. The old one stops working."""
    server = await _load(db, server_id)
    token = new_server_token()
    server.token_hash = hash_token(token)
    server.token_created_at = datetime.now(UTC)
    audit(db, actor, "minecraft.token_replaced", "minecraft_server", server.id, server.name)
    await db.commit()
    return ServerTokenResponse(token=token)


@router.delete("/{server_id}/token", status_code=204, dependencies=[*SENSITIVE, MANAGE])
async def revoke_token(
    server_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    server = await _load(db, server_id)
    server.token_hash = None
    server.token_created_at = None
    audit(db, actor, "minecraft.token_revoked", "minecraft_server", server.id, server.name)
    await db.commit()


@router.post(
    "/{server_id}/bot-token", response_model=ServerTokenResponse, dependencies=[*SENSITIVE, MANAGE]
)
async def replace_bot_token(
    server_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ServerTokenResponse:
    """A new token for HungerNet Bot, shown once. The old one stops working."""
    server = await _load(db, server_id)
    token = new_bot_token()
    server.bot_token_hash = hash_token(token)
    server.bot_token_created_at = datetime.now(UTC)
    server.bot_seen_at = None
    audit(db, actor, "minecraft.bot_token_replaced", "minecraft_server", server.id, server.name)
    await db.commit()
    return ServerTokenResponse(token=token)


@router.delete("/{server_id}/bot-token", status_code=204, dependencies=[*SENSITIVE, MANAGE])
async def revoke_bot_token(
    server_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    server = await _load(db, server_id)
    server.bot_token_hash = server.bot_token_created_at = server.bot_seen_at = None
    audit(db, actor, "minecraft.bot_token_revoked", "minecraft_server", server.id, server.name)
    await db.commit()


@router.post(
    "/{server_id}/feast-and-famine",
    response_model=ServerTokenResponse,
    dependencies=[*SENSITIVE, MANAGE],
)
async def link_feast_and_famine(
    server_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ServerTokenResponse:
    """A new token for the server's Feast & Famine mod, shown once. The old one stops working."""
    server = await _load(db, server_id)
    token = await feast_and_famine.replace_token(db, server)
    audit(
        db, actor, "minecraft.feast_and_famine_linked", "minecraft_server", server.id, server.name
    )
    await db.commit()
    return ServerTokenResponse(token=token)


@router.delete("/{server_id}/feast-and-famine", status_code=204, dependencies=[*SENSITIVE, MANAGE])
async def unlink_feast_and_famine(
    server_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Its site no longer shows any of it."""
    server = await _load(db, server_id)
    link = await db.get(FeastAndFamineLink, server.id)
    if link is not None:
        await db.delete(link)
        audit(
            db,
            actor,
            "minecraft.feast_and_famine_unlinked",
            "minecraft_server",
            server.id,
            server.name,
        )
        await db.commit()


@router.delete("/{server_id}", status_code=204, dependencies=[*SENSITIVE, MANAGE])
async def delete_server(
    server_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Remove a server with its history and statistics. Linked accounts stay linked."""
    server = await _load(db, server_id)
    audit(db, actor, "minecraft.server_deleted", "minecraft_server", server.id, server.name)
    await db.delete(server)
    await db.commit()
