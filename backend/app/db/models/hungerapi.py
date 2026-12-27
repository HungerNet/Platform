"""HungerAPI: who may read the Hunger SMP server through HungerBridge, and with which token.

People ask for a token (a request); someone approves it, or the settings do; then they collect it.
Its secret is made by HungerBridge at that moment, shown once and never stored here.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

# ``approved`` waits to be collected, ``lapsed`` waited too long, ``collected`` became a token.
HUNGERAPI_REQUEST_STATUSES = (
    "pending",
    "approved",
    "denied",
    "withdrawn",
    "lapsed",
    "collected",
)


def _now() -> datetime:
    return datetime.now(UTC)


def _id() -> str:
    return str(uuid4())


class HungerApiSettings(Base):
    """One row (id 1): what people can ask for and who may ask."""

    __tablename__ = "hungerapi_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Where people's programs connect, and where this API does if that's somewhere else.
    api_url: Mapped[str] = mapped_column(String(255), nullable=False)
    bridge_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Markdown above the request form.
    intro: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Permission node -> {"level", "preselected", "description"}; the defaults are in scopes.py.
    scopes: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    # [{"days", "level"}], 0 days for a token that doesn't expire.
    lifetimes: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    max_tokens: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    max_pending: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    min_account_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    min_reason_length: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    require_verified_email: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    require_linked_player: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # After a denial, before the next request.
    wait_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # How long an approved token can be collected.
    collect_days: Mapped[int] = mapped_column(Integer, default=14, nullable=False)
    # Days before a token expires that its owner is told; 0 for never.
    expiry_notice_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    notify_reviewers: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Whether hungersmp.com/api can ask the server a few things for anyone (demo.py).
    demo: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class HungerApiTier(Base):
    """A rate limit people can ask for. With ``burst`` and ``rps`` each token has that for itself.
    Without, what it really is comes from the policy of the tier's issuers."""

    __tablename__ = "hungerapi_tiers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    name: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(String(300), nullable=True)
    level: Mapped[str] = mapped_column(String(12), default="review", nullable=False)
    burst: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class HungerApiIssuer(Base):
    """A HungerBridge token that may create others. Everyone whose token it made shares its rate
    limit, unless its policy lets each have their own (``token_burst``, ``token_rps``)."""

    __tablename__ = "hungerapi_issuers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    # Null for one that makes tokens for every tier with a speed of its own.
    tier_id: Mapped[str | None] = mapped_column(
        ForeignKey("hungerapi_tiers.id", ondelete="RESTRICT"), index=True, nullable=True
    )
    token_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    encrypted_secret: Mapped[str] = mapped_column(Text, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # What HungerBridge said about it last time.
    policy: Mapped[str | None] = mapped_column(String(128), nullable=True)
    permissions: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    burst: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    allowed_ips: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    # How many tokens it can have in use; null before HungerBridge 5-beta.2, which is 100.
    token_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The highest limit it can give each token for itself; null if they share its own.
    token_burst: Mapped[int | None] = mapped_column(Integer, nullable=True)
    token_rps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Why it can't be used, or null.
    problem: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )

    tier = relationship("HungerApiTier", lazy="joined")


class HungerApiRequest(Base):
    __tablename__ = "hungerapi_requests"
    __table_args__ = (Index("ix_hungerapi_requests_status_created", "status", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    # What it's for, in the person's words: "Discord status bot".
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    scopes: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    tier_id: Mapped[str | None] = mapped_column(
        ForeignKey("hungerapi_tiers.id", ondelete="SET NULL"), nullable=True
    )
    days: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    status: Mapped[str] = mapped_column(String(12), default="pending", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    # The decision. What was granted may be less than what was asked for.
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Null for one the settings approved.
    decided_by_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    message: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    granted_scopes: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    granted_tier_id: Mapped[str | None] = mapped_column(
        ForeignKey("hungerapi_tiers.id", ondelete="SET NULL"), nullable=True
    )
    granted_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    collect_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user = relationship("User", foreign_keys=[user_id], lazy="joined")
    decided_by = relationship("User", foreign_keys=[decided_by_id], lazy="joined")
    tier = relationship("HungerApiTier", foreign_keys=[tier_id], lazy="joined")
    granted_tier = relationship("HungerApiTier", foreign_keys=[granted_tier_id], lazy="joined")


class HungerApiToken(Base):
    """A token on the server. The row outlives its owner's account until HungerBridge has removed
    the token too (``removed_at``)."""

    __tablename__ = "hungerapi_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_id)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    request_id: Mapped[str | None] = mapped_column(
        ForeignKey("hungerapi_requests.id", ondelete="SET NULL"), nullable=True
    )
    # Null once the issuer is gone, and with it the token.
    issuer_id: Mapped[str | None] = mapped_column(
        ForeignKey("hungerapi_issuers.id", ondelete="SET NULL"), index=True, nullable=True
    )
    tier_id: Mapped[str | None] = mapped_column(
        ForeignKey("hungerapi_tiers.id", ondelete="SET NULL"), nullable=True
    )
    # Its own rate limit; null if it shares the issuer's.
    burst: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # HungerBridge's id of it.
    token_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    scopes: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expiry_noticed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ended_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), index=True, nullable=True
    )
    end_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # How it's used, as of ``usage_at``; null until HungerBridge has said.
    usage_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    requests: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    limited: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)

    user = relationship("User", lazy="joined")
    tier = relationship("HungerApiTier", lazy="joined")
    issuer = relationship("HungerApiIssuer", lazy="joined")
