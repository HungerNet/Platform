from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel

from app.schemas.project import ProjectPerson, ProjectRef, TeamRef


class InvitationResponse(BaseModel):
    """An open invitation, for the person who got it. To a ``team`` or a ``project``."""

    id: str
    team: TeamRef | None = None
    project: ProjectRef | None = None
    role: str
    invited_by: ProjectPerson | None = None
    created_at: datetime
    expires_at: datetime
