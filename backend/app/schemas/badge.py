from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.schemas.public import ProfileBadge, ProfilePerson
from app.schemas.user import HEX_COLOR

# Drawn by ``BADGE_ICONS`` in packages/ui/src/ProfileBadge.tsx; keep the two in step.
BADGE_ICONS = (
    "award",
    "medal",
    "trophy",
    "crown",
    "star",
    "sparkles",
    "gem",
    "heart",
    "shield",
    "badge-check",
    "flame",
    "zap",
    "rocket",
    "gift",
    "party",
    "flag",
    "bug",
    "code",
    "hammer",
    "wrench",
    "palette",
    "camera",
    "music",
    "book",
    "languages",
    "message",
    "handshake",
    "globe",
    "map",
    "gamepad",
    "sword",
    "pickaxe",
    "leaf",
    "snowflake",
    "ghost",
    "bot",
    "coffee",
)


class BadgeWriteRequest(BaseModel):
    label: str = Field(max_length=40)
    description: str = Field(max_length=500)
    # ``None`` for the profile's accent colour.
    color: str | None = Field(pattern=HEX_COLOR)
    icon: str

    @field_validator("label")
    @classmethod
    def one_line(cls, value: str) -> str:
        if not (value := " ".join(value.split())):
            raise ValueError("Give the badge a name")
        return value

    @field_validator("description")
    @classmethod
    def described(cls, value: str) -> str:
        if not (value := value.strip()):
            raise ValueError("Say what the badge is for")
        return value

    @field_validator("color")
    @classmethod
    def lowercase(cls, value: str | None) -> str | None:
        return value and value.lower()

    @field_validator("icon")
    @classmethod
    def known(cls, value: str) -> str:
        if value not in BADGE_ICONS:
            raise ValueError("Pick one of the icons")
        return value


class BadgeDetailsResponse(ProfileBadge):
    """A badge with the people who have it, as anyone may see them."""

    automatic: bool
    # People whose profile is public; the others aren't counted or listed.
    total: int
    holders: list[ProfilePerson]


class BadgeAdminResponse(ProfileBadge):
    automatic: bool
    holders: int
    # How an automatic badge looks unless it's changed.
    original: ProfileBadge | None = None


class BadgePerson(ProfilePerson):
    id: str


class BadgeHolder(BadgePerson):
    given_at: datetime | None = None


class BadgeHoldersPage(BaseModel):
    items: list[BadgeHolder]
    total: int
    limit: int
    offset: int


class BadgeGiveRequest(BaseModel):
    user_ids: list[str] = Field(min_length=1, max_length=50)


class BadgeGiveResponse(BaseModel):
    # Without those who had it already.
    given: int
