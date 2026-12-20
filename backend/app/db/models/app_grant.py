"""Remembered account authorizations ("Connected apps").

A grant records that a user authorized a first-party application to receive their profile.
First-party apps are granted automatically on first sign-in (no consent prompt); the grant is
shown in Account → Connected apps, where revoking it signs the app out (its refresh tokens
are revoked) and the next sign-in records a new grant.
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def _now() -> datetime:
    return datetime.now(UTC)


class AppGrant(Base):
    __tablename__ = "app_grants"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    client_id: Mapped[str] = mapped_column(String(48), primary_key=True)
    scope: Mapped[str] = mapped_column(String(64), default="profile", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    last_used_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
