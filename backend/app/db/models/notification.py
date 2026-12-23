"""Watched projects, the notifications behind the bell, and release news waiting for a summary."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def _now() -> datetime:
    return datetime.now(UTC)


class ProjectWatch(Base):
    """Someone who wants to hear about a project's releases."""

    __tablename__ = "project_watches"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    # Choices for this project alone; None follows the person's own (``services/topics.py``).
    # Emails: ``instant``, ``daily``, ``weekly`` or ``off``. Versions: ``all`` or ``stable``.
    email: Mapped[str | None] = mapped_column(String(16), nullable=True)
    versions: Mapped[str | None] = mapped_column(String(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notifications_user_id_created_at", "user_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    # What it's about (``release``, ``transfer``, ``badge``, ...): picks the icon.
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str | None] = mapped_column(String(500), nullable=True)
    url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Goes away with the project it's about.
    project_id: Mapped[str | None] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ReleaseDigestItem(Base):
    """A release that goes into someone's next daily or weekly summary."""

    __tablename__ = "release_digest_items"
    __table_args__ = (Index("ix_release_digest_items_cadence_created_at", "cadence", "created_at"),)

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    release_id: Mapped[str] = mapped_column(
        ForeignKey("project_releases.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    cadence: Mapped[str] = mapped_column(String(16), nullable=False)  # daily or weekly
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
