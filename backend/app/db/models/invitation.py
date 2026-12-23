"""Invitations to a team, or to maintain a project. Nobody is added without accepting one.

They lapse after ``INVITATION_DAYS``. One open invitation per person for each team or project.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.models.project import Project
    from app.db.models.team import Team

INVITATION_DAYS = 14


def _now() -> datetime:
    return datetime.now(UTC)


class Invitation(Base):
    __tablename__ = "invitations"
    __table_args__ = (
        UniqueConstraint("team_id", "user_id", name="uq_invitations_team_id_user_id"),
        UniqueConstraint("project_id", "user_id", name="uq_invitations_project_id_user_id"),
        CheckConstraint(
            "(team_id IS NULL) <> (project_id IS NULL)", name="ck_invitations_one_target"
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    team_id: Mapped[str | None] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), nullable=True
    )
    project_id: Mapped[str | None] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    invited_by_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # ``admin`` or ``member`` of the team; ``maintainer`` of the project.
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    team: Mapped[Team | None] = relationship(back_populates="invitations")
    project: Mapped[Project | None] = relationship(back_populates="invitations")
    user = relationship("User", foreign_keys=[user_id], lazy="joined")
    invited_by = relationship("User", foreign_keys=[invited_by_id], lazy="joined")
