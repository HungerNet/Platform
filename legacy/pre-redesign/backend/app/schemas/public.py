from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.user import ProfileGradient


class PublicRoleResponse(BaseModel):
    id: str
    name: str
    color: str


class PublicProfileResponse(BaseModel):
    id: str
    username: str
    display_name: str
    avatar_url: str | None = None
    bio: str | None = None
    background_url: str | None = None
    background_gradient: ProfileGradient | None = None
    presence: Literal["online", "idle", "dnd", "offline"] = "offline"
    # Hidden while the user appears offline (offline or invisible), as on Discord.
    custom_status: str | None = None
    roles: list[PublicRoleResponse] = Field(default_factory=list)
