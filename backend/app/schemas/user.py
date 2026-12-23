from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.security import validate_password
from app.schemas.auth import RECOVERY_CODE_FIELD, SIX_DIGITS
from app.schemas.project import ProjectRef
from app.services.presence_service import INVISIBLE_DURATIONS_MINUTES
from app.services.topics import EMAIL_TOPICS, SITE_TOPICS, ReleaseEmails, ReleaseVersions

HEX_COLOR = r"^#[0-9a-fA-F]{6}$"


class ProfileGradient(BaseModel):
    start: str = Field(pattern=HEX_COLOR)
    end: str = Field(pattern=HEX_COLOR)


PROFILE_LINK_KINDS = (
    "website",
    "github",
    "modrinth",
    "discord",
    "youtube",
    "x",
    "bluesky",
    "twitch",
    "other",
)
_URL = re.compile(r"https?://[^\s]+")


class ProfileLink(BaseModel):
    kind: str
    url: str = Field(min_length=1, max_length=500)
    # Shown instead of the kind's name (useful for ``website`` and ``other``).
    label: str | None = Field(default=None, max_length=40)

    @field_validator("kind")
    @classmethod
    def validate_kind(cls, value: str) -> str:
        if value not in PROFILE_LINK_KINDS:
            raise ValueError("Unknown link type")
        return value

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        value = value.strip()
        if not _URL.fullmatch(value):
            raise ValueError("Links must be absolute http(s) URLs")
        return value

    @field_validator("label")
    @classmethod
    def strip_label(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class UserMeResponse(BaseModel):
    id: str
    username: str
    email: str | None = None
    email_verified: bool = False
    # A requested new address that hasn't been confirmed yet.
    pending_email: str | None = None
    # Whether the platform can send email at all (hides what depends on it).
    email_available: bool = False
    display_name: str
    avatar_url: str | None = None
    bio: str | None = None
    profile_visibility: str = "public"
    profile_background_url: str | None = None
    profile_gradient: ProfileGradient | None = None
    profile_links: list[ProfileLink] = Field(default_factory=list)
    profile_readme: str | None = None
    accent_color: str | None = None
    show_starred: bool = True
    show_teams: bool = True
    show_presence: bool = True
    has_password: bool = False
    is_active: bool = True
    is_superuser: bool = False
    totp_enabled: bool = False
    mfa_required: bool = False


class UserUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    username: str | None = Field(default=None, min_length=1, max_length=64)
    email: str | None = Field(default=None, max_length=254)
    bio: str | None = Field(default=None, max_length=500)
    profile_visibility: str | None = Field(default=None, pattern="^(public|private)$")
    # Setting a gradient removes any uploaded background image (they are mutually exclusive).
    # Send ``null`` to clear the gradient.
    profile_gradient: ProfileGradient | None = None
    profile_links: list[ProfileLink] | None = Field(default=None, max_length=8)
    profile_readme: str | None = Field(default=None, max_length=10_000)
    # ``null`` clears it (the profile then uses its banner colour).
    accent_color: str | None = Field(default=None, pattern=HEX_COLOR)
    show_starred: bool | None = None
    show_teams: bool | None = None
    show_presence: bool | None = None

    @field_validator("profile_links")
    @classmethod
    def validate_links(cls, value: list[ProfileLink] | None) -> list[ProfileLink]:
        if value is None:
            raise ValueError("Send an empty list to remove every link")
        return value

    @field_validator("profile_readme")
    @classmethod
    def strip_readme(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @field_validator("accent_color")
    @classmethod
    def lower_accent(cls, value: str | None) -> str | None:
        return value.lower() if value else None

    @field_validator("show_starred", "show_teams", "show_presence")
    @classmethod
    def require_switch(cls, value: bool | None) -> bool:
        if value is None:
            raise ValueError("Use true or false")
        return value

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str | None) -> str:
        if value is None or not value.strip():
            raise ValueError("Display name cannot be empty")
        return value

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str | None) -> str:
        if value is None or not re.fullmatch(r"[a-z0-9_]+", value):
            raise ValueError(
                "Username must contain only lowercase letters, numbers, and underscores"
            )
        return value

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str:
        normalized = value.strip().lower() if value else ""
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalized):
            raise ValueError("Enter a valid email address")
        return normalized

    @field_validator("profile_visibility")
    @classmethod
    def validate_profile_visibility(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Profile visibility cannot be null")
        return value


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return validate_password(value)


class PasswordSetupRequest(BaseModel):
    new_password: str = Field(max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return validate_password(value)


class MfaDisableRequest(BaseModel):
    """The password (accounts that have one) plus an authenticator code or a recovery code."""

    current_password: str | None = Field(default=None, min_length=1, max_length=128)
    code: str | None = Field(default=None, pattern=SIX_DIGITS)
    recovery_code: str | None = RECOVERY_CODE_FIELD


class RecoveryCodesStatus(BaseModel):
    total: int
    remaining: int
    generated_at: datetime | None = None


class RecoveryCodesResponse(BaseModel):
    """Shown once; only hashes are stored."""

    codes: list[str]


class VerificationSentResponse(BaseModel):
    email: str


class NotificationPreferences(BaseModel):
    email: dict[str, bool]
    """By topic (``services/topics.py``), for those that can be emailed."""
    site: dict[str, bool]
    """By topic, for those the bell can show."""
    release_emails: ReleaseEmails
    """How release emails come, when they're on."""
    release_versions: ReleaseVersions
    available: bool
    """Whether the platform can send email at all."""
    verified: bool
    """Only confirmed addresses get these emails."""


class NotificationPreferencesUpdate(BaseModel):
    email: dict[str, bool] | None = None
    site: dict[str, bool] | None = None
    release_emails: ReleaseEmails | None = None
    release_versions: ReleaseVersions | None = None

    @field_validator("email")
    @classmethod
    def known_email_topics(cls, value: dict[str, bool] | None) -> dict[str, bool] | None:
        if value and not value.keys() <= set(EMAIL_TOPICS):
            raise ValueError("Unknown topic")
        return value

    @field_validator("site")
    @classmethod
    def known_site_topics(cls, value: dict[str, bool] | None) -> dict[str, bool] | None:
        if value and not value.keys() <= set(SITE_TOPICS):
            raise ValueError("Unknown topic")
        return value


class LinkedIdentityResponse(BaseModel):
    provider: str
    linked_at: datetime
    provider_email: str | None = None


class SessionDeviceResponse(BaseModel):
    id: str
    device_label: str | None = None
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    current: bool


PresenceChoice = Literal["online", "idle", "dnd", "invisible"]


class PresenceResponse(BaseModel):
    status: PresenceChoice
    custom_status: str | None = None
    invisible_until: datetime | None = None
    effective: Literal["online", "idle", "dnd", "offline"]


class PresenceUpdateRequest(BaseModel):
    status: PresenceChoice | None = None
    # Free text including Unicode and emoji, e.g. "🚀 Working on HungerNet". Empty clears it.
    custom_status: str | None = Field(default=None, max_length=128)
    # Only for ``status == "invisible"``: 60/120/240/480 minutes, or null for "until disabled".
    invisible_minutes: int | None = None

    @field_validator("custom_status")
    @classmethod
    def normalize_custom_status(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = "".join(ch for ch in value if ch.isprintable() or ch in "‍️").strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_invisible_window(self) -> PresenceUpdateRequest:
        if self.invisible_minutes is not None:
            if self.status != "invisible":
                raise ValueError("invisible_minutes requires status 'invisible'")
            if self.invisible_minutes not in INVISIBLE_DURATIONS_MINUTES:
                raise ValueError("Unsupported invisibility duration")
        return self


class PresenceHeartbeatRequest(BaseModel):
    # True when the client observed user input recently (pointer, keyboard, focus).
    active: bool = True


class AccountDeletionTeam(BaseModel):
    slug: str
    name: str
    members: int


class AccountDeletionPlanResponse(BaseModel):
    """What deleting the account would remove, and what stops it."""

    projects: list[ProjectRef]
    teams: list[AccountDeletionTeam]
    blocking_teams: list[AccountDeletionTeam]
    last_superuser: bool
    blocked: bool


class AccountDeleteRequest(BaseModel):
    username: str = Field(min_length=1, max_length=69)
    """Typed by the person to confirm; must match their username."""


class LegalStatusResponse(BaseModel):
    """Whether the signed-in account is up to date with the terms and privacy policy."""

    terms_version: str
    privacy_version: str
    accepted_terms_version: str | None
    terms_accepted_at: datetime | None
    seen_privacy_version: str | None
    needs_terms: bool
    needs_privacy: bool


class LegalAcceptRequest(BaseModel):
    """Accept these terms and/or record that this privacy policy was shown. Each value must
    be the current version, so an out-of-date page can't accept text it never showed."""

    terms_version: str | None = Field(default=None, max_length=16)
    privacy_version: str | None = Field(default=None, max_length=16)
