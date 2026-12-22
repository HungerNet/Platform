"""Operational records: grouped errors from the API and the web apps, and backup runs."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

ERROR_STATUSES = ("open", "resolved", "ignored")
BACKUP_STATUSES = ("running", "succeeded", "failed")


def _now() -> datetime:
    return datetime.now(UTC)


class ErrorEvent(Base):
    """One kind of error (same fingerprint), with a count and its latest occurrence."""

    __tablename__ = "error_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    # "api", or "web:<app id>" for reports from a browser.
    source: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(120), nullable=False)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    location: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(12), default="open", nullable=False, index=True)
    count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    first_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False, index=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    alerted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_context: Mapped[dict[str, object]] = mapped_column(JSON, default=dict, nullable=False)
    last_stack: Mapped[str | None] = mapped_column(Text, nullable=True)


class BackupRun(Base):
    __tablename__ = "backup_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    trigger: Mapped[str] = mapped_column(String(16), nullable=False)  # schedule | manual | cli
    status: Mapped[str] = mapped_column(String(12), default="running", nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False, index=True
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    encrypted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    uploaded: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    remote_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    tables: Mapped[dict[str, int]] = mapped_column(JSON, default=dict, nullable=False)
    error: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    created_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
