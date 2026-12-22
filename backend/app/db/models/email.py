"""Outgoing email: where it is sent from, how, and what happened to each message.

* ``EmailTransport``: a way to deliver mail. ``cloudflare`` uses a Cloudflare API token, both as
  the SMTP password for ``smtp.mx.cloudflare.net`` and for the Cloudflare API (sending domains,
  DNS, suppressions, or REST delivery). ``smtp`` is any other SMTP server.
* ``EmailSender``: a From address on some domain, delivered through one transport, optionally
  reserved for particular apps (``hungersmp``) and kinds of mail (``security``).
* ``EmailMessage``: the outbox and delivery log. The rendered body is encrypted and erased once
  the message is sent or given up on, since many bodies carry one-time links and codes.
* ``EmailSuppression``: addresses we never write to.
* ``EmailSettings``: the single row of global switches.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

TRANSPORT_KINDS = ("cloudflare", "smtp")
DELIVERY_METHODS = ("smtp", "api")
SMTP_SECURITY = ("tls", "starttls", "none")
MESSAGE_STATUSES = ("queued", "sending", "sent", "failed", "cancelled", "suppressed", "expired")
# security: verification, resets, codes and account-change notices (always sent).
# account: messages from an administrator about the account (always sent).
# sign_in / activity: optional, the person can turn them off.
# system: alerts for administrators. test: test messages from the admin app.
EMAIL_CATEGORIES = ("security", "account", "sign_in", "activity", "releases", "system", "test")
OPTIONAL_CATEGORIES = ("sign_in", "activity", "releases")


def _now() -> datetime:
    return datetime.now(UTC)


class EmailTransport(Base):
    __tablename__ = "email_transports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Cloudflare
    cloudflare_account_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    encrypted_api_token: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    # smtp (default) or api; with fallback on, the other method is tried when the first one
    # can't be reached (only for Cloudflare, where one token works for both).
    delivery_method: Mapped[str] = mapped_column(String(10), default="smtp", nullable=False)
    fallback_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Any SMTP server
    smtp_host: Mapped[str | None] = mapped_column(String(255), nullable=True)
    smtp_port: Mapped[int | None] = mapped_column(Integer, nullable=True)
    smtp_security: Mapped[str | None] = mapped_column(String(10), nullable=True)
    smtp_username: Mapped[str | None] = mapped_column(String(255), nullable=True)
    encrypted_smtp_password: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    # Health
    last_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, nullable=False
    )

    senders: Mapped[list[EmailSender]] = relationship(back_populates="transport")


class EmailSender(Base):
    __tablename__ = "email_senders"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    transport_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("email_transports.id", ondelete="RESTRICT"), nullable=False
    )
    address: Mapped[str] = mapped_column(String(254), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    reply_to: Mapped[str | None] = mapped_column(String(254), nullable=True)
    # Empty = any app / any kind of mail. The most specific enabled sender wins.
    apps: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    categories: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, nullable=False
    )

    transport: Mapped[EmailTransport] = relationship(back_populates="senders")


class EmailMessage(Base):
    __tablename__ = "email_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False, index=True)
    priority: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    category: Mapped[str] = mapped_column(String(24), nullable=False)
    template: Mapped[str] = mapped_column(String(48), nullable=False)
    app_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    to_address: Mapped[str] = mapped_column(String(254), nullable=False, index=True)
    to_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sender_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("email_senders.id", ondelete="SET NULL"), nullable=True
    )
    transport_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("email_transports.id", ondelete="SET NULL"), nullable=True
    )
    from_address: Mapped[str | None] = mapped_column(String(254), nullable=True)
    provider: Mapped[str | None] = mapped_column(String(24), nullable=True)
    provider_message_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    # Encrypted JSON {"html", "text", "headers"}; erased once the message is final.
    payload: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    next_attempt_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False, index=True
    )
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(500), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True, unique=True)
    meta: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)


class EmailSuppression(Base):
    __tablename__ = "email_suppressions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    address: Mapped[str] = mapped_column(String(254), nullable=False, unique=True)
    reason: Mapped[str] = mapped_column(String(24), default="manual", nullable=False)
    note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class EmailSettings(Base):
    __tablename__ = "email_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1, autoincrement=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    sign_in_alerts: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    error_alert_recipients: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    retention_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    recipient_hourly_limit: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, nullable=False
    )
