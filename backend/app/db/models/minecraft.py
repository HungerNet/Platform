"""Minecraft servers, their players, and the players' linked HungerNet accounts.

The server's own mod (Hunger SMP Link) reports players and statistics with the server's token;
the API measures whether the server is up and how many people are on it.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any
from uuid import uuid4

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

MINECRAFT_EDITIONS = ("java", "bedrock")


def _now() -> datetime:
    return datetime.now(UTC)


class MinecraftServer(Base):
    __tablename__ = "minecraft_servers"
    __table_args__ = (
        UniqueConstraint("bot_token_hash", name="uq_minecraft_servers_bot_token_hash"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    # Used in URLs, e.g. ``hungersmp``.
    key: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Where its player pages are, e.g. ``https://hungersmp.com``.
    website_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    monitored: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # The mod's bearer token, hashed. Null until one is made in the admin app.
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    token_created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # The mod's last report: the most direct answer to "is it up, and who's on".
    reported_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reported_players: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reported_max_players: Mapped[int | None] = mapped_column(Integer, nullable=True)
    platform: Mapped[str | None] = mapped_column(String(32), nullable=True)
    minecraft_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    mod_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # For HungerNet Bot, which gives linked players a role on Discord. It can read nothing else.
    bot_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    bot_token_created_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    bot_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Weeks and months that ended by this day have their winners stored.
    settled_through: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class FeastAndFamineReport(Base):
    """What a server last said about its Feast & Famine. No row means it doesn't have the mod."""

    __tablename__ = "feast_and_famine_reports"

    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), primary_key=True
    )
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # A ``FafSnapshot``.
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)


class FeastAndFamineEvent(Base):
    """News of a server's Feast & Famine, kept for a day for HungerNet Bot."""

    __tablename__ = "feast_and_famine_events"
    __table_args__ = (
        UniqueConstraint("server_id", "event_id", name="uq_feast_and_famine_events_event"),
        # An id is never used again: the bot asks for everything after the last one it had.
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), nullable=False
    )
    # The mod's own, so news sent twice is kept once.
    event_id: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    body: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)


class MinecraftSample(Base):
    """One measurement of a server. No row means nobody was measuring, not that it was down."""

    __tablename__ = "minecraft_samples"

    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), primary_key=True
    )
    # Minutes since 1970: compact, and groups into buckets the same way on every database.
    minute: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    online: Mapped[bool] = mapped_column(Boolean, nullable=False)
    players: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_players: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class MinecraftPlayer(Base):
    __tablename__ = "minecraft_players"

    uuid: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(32), nullable=False)
    name_lower: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    edition: Mapped[str] = mapped_column(String(8), default="java", nullable=False)
    # Hidden players have no statistics here and show up nowhere public.
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Whether HungerBridge was told to keep them out of HungerAPI (services/hungerapi/privacy.py).
    hidden_in_api: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # When they stopped being hidden: the servers are asked for their statistics again.
    shown_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # The skin's id on textures.minecraft.net, looked up now and then.
    skin: Mapped[str | None] = mapped_column(String(80), nullable=True)
    skin_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    linked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Whether the player page and the HungerNet profile point at each other.
    show_on_profile: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )

    user = relationship("User", lazy="joined")


class MinecraftStats(Base):
    """A player's totals on one server."""

    __tablename__ = "minecraft_stats"
    __table_args__ = tuple(
        Index(f"ix_minecraft_stats_{column}", "server_id", column)
        for column in (
            "play_seconds",
            "deaths",
            "player_kills",
            "mob_kills",
            "distance_cm",
            "blocks_mined",
            "villager_trades",
            "xp_centilevels",
        )
    )

    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), primary_key=True
    )
    player_uuid: Mapped[str] = mapped_column(
        ForeignKey("minecraft_players.uuid", ondelete="CASCADE"), primary_key=True, index=True
    )
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    play_seconds: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    deaths: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    player_kills: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    mob_kills: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    distance_cm: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    blocks_mined: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    # ``None`` until the mod has reported it: what it says first is the past, not today's.
    villager_trades: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Not a total: the level the player has right now, in hundredths. ``None`` until reported.
    xp_centilevels: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Shown on the player's page only: jumps, damage dealt, most mined blocks, most killed mobs.
    details: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

    player: Mapped[MinecraftPlayer] = relationship(lazy="joined")


class MinecraftDay(Base):
    """What a player added to their totals on one day (UTC)."""

    __tablename__ = "minecraft_days"

    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), primary_key=True
    )
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    player_uuid: Mapped[str] = mapped_column(
        ForeignKey("minecraft_players.uuid", ondelete="CASCADE"), primary_key=True, index=True
    )
    play_seconds: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    deaths: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    player_kills: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    mob_kills: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    distance_cm: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    blocks_mined: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    villager_trades: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)


class MinecraftMilestone(Base):
    """A round number a player reached (``services/minecraft/milestones.py``)."""

    __tablename__ = "minecraft_milestones"
    __table_args__ = (Index("ix_minecraft_milestones_reached_at", "server_id", "reached_at"),)

    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), primary_key=True
    )
    player_uuid: Mapped[str] = mapped_column(
        ForeignKey("minecraft_players.uuid", ondelete="CASCADE"), primary_key=True, index=True
    )
    board: Mapped[str] = mapped_column(String(24), primary_key=True)
    value: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=False)
    # ``None``: it was reached before the platform was counting.
    reached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MinecraftWin(Base):
    """First on a leaderboard when a week or month was over (``services/minecraft/winners.py``)."""

    __tablename__ = "minecraft_wins"

    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(8), primary_key=True)
    start: Mapped[date] = mapped_column(Date, primary_key=True)
    board: Mapped[str] = mapped_column(String(24), primary_key=True)
    # Several, if they had the same.
    player_uuid: Mapped[str] = mapped_column(
        ForeignKey("minecraft_players.uuid", ondelete="CASCADE"), primary_key=True, index=True
    )
    value: Mapped[int] = mapped_column(BigInteger, nullable=False)


class MinecraftLinkCode(Base):
    """The code ``/link`` shows in game, to enter on the account site."""

    __tablename__ = "minecraft_link_codes"

    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    player_uuid: Mapped[str] = mapped_column(
        ForeignKey("minecraft_players.uuid", ondelete="CASCADE"), unique=True, nullable=False
    )
    server_id: Mapped[str] = mapped_column(
        ForeignKey("minecraft_servers.id", ondelete="CASCADE"), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
