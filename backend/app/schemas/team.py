from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class TeamWriteRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    # Generated from the name when empty; fixed once the team exists.
    slug: str | None = Field(default=None, max_length=48, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    description: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Name is required")
        return value.strip()

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class TeamMemberRequest(BaseModel):
    username: str = Field(min_length=1, max_length=69)
    role: Literal["admin", "member"] = "member"


class TeamRoleRequest(BaseModel):
    role: Literal["admin", "member"]


class TeamOwnerRequest(BaseModel):
    username: str = Field(min_length=1, max_length=69)


class TeamPerson(BaseModel):
    username: str
    display_name: str
    avatar_url: str | None = None
    role: str


class TeamInvitation(TeamPerson):
    """Someone who hasn't answered yet, with the role they would have."""

    expires_at: datetime


class TeamResponse(BaseModel):
    id: str
    slug: str
    name: str
    description: str | None = None
    created_at: datetime
    members: list[TeamPerson] = Field(default_factory=list)
    # owner | admin | member | moderator | None (for the signed-in viewer)
    viewer_role: str | None = None
    # Shown to the people who can invite only.
    invitations: list[TeamInvitation] = Field(default_factory=list)
