from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.user import ProfileGradient, ProfileLink


class PublicRoleResponse(BaseModel):
    id: str
    name: str
    color: str


class ProfileBadge(BaseModel):
    key: str
    label: str
    description: str
    # ``#rrggbb``; without one it takes the profile's accent colour.
    color: str | None = None
    # One of ``BADGE_ICONS`` (schemas/badge.py).
    icon: str


class ProfileStats(BaseModel):
    projects: int = 0
    stars: int = 0
    # Summed from the cached Modrinth numbers of their public projects; ``None`` if none.
    downloads: int | None = None
    followers: int = 0
    following: int = 0


class ProfilePerson(BaseModel):
    username: str
    display_name: str
    avatar_url: str | None = None


class FollowState(BaseModel):
    following: bool
    followers: int


class ActivityProject(BaseModel):
    slug: str
    title: str
    listing: str
    icon_url: str | None = None
    owner: str | None = None
    team: str | None = None


class ActivityItem(BaseModel):
    """One entry in a profile's (or your following) feed."""

    kind: Literal["published", "release", "joined_team", "starred"]
    at: datetime
    actor: ProfilePerson
    project: ActivityProject | None = None
    version: str | None = None
    team_slug: str | None = None
    team_name: str | None = None


class UserReportRequest(BaseModel):
    reason: Literal["spam", "impersonation", "harassment", "inappropriate", "other"]
    details: str | None = Field(default=None, max_length=2000)


class UserReportResponse(BaseModel):
    id: str
    reason: str
    details: str | None = None
    status: str
    resolution_note: str | None = None
    reporter: str | None = None
    created_at: datetime
    resolved_at: datetime | None = None
    user: ProfilePerson
    user_id: str


class ProfilePlayer(BaseModel):
    """A linked player on a HungerNet profile."""

    uuid: str
    name: str
    edition: str
    skin: str | None = None
    server: str | None = None
    play_seconds: int | None = None
    # Their page on the server's site.
    url: str | None = None
    # The best few, e.g. "100 hours played".
    milestones: list[str] = Field(default_factory=list)
    # Whether they won the latest week and month: theirs until the next winners are known.
    titles: list[Literal["week", "month"]] = Field(default_factory=list)


class SitemapEntry(BaseModel):
    path: str
    updated_at: datetime | None = None


class PublicProfileResponse(BaseModel):
    id: str
    username: str
    display_name: str
    avatar_url: str | None = None
    bio: str | None = None
    background_url: str | None = None
    background_gradient: ProfileGradient | None = None
    # ``None`` when the person hides their online status.
    presence: Literal["online", "idle", "dnd", "offline"] | None = "offline"
    # Hidden while the user appears offline (offline or invisible), as on Discord.
    custom_status: str | None = None
    roles: list[PublicRoleResponse] = Field(default_factory=list)
    links: list[ProfileLink] = Field(default_factory=list)
    readme: str | None = None
    accent_color: str | None = None
    joined_at: datetime | None = None
    badges: list[ProfileBadge] = Field(default_factory=list)
    stats: ProfileStats = Field(default_factory=lambda: ProfileStats())
    # Linked Minecraft accounts they chose to show.
    minecraft: list[ProfilePlayer] = Field(default_factory=list)
    # Privacy switches, so clients skip sections the person hides.
    show_starred: bool = True
    show_teams: bool = True
