from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.security import validate_password
from app.services.presence_service import INVISIBLE_DURATIONS_MINUTES

HEX_COLOR = r"^#[0-9a-fA-F]{6}$"


class ProfileGradient(BaseModel):
    start: str = Field(pattern=HEX_COLOR)
    end: str = Field(pattern=HEX_COLOR)


class UserMeResponse(BaseModel):
    id: str
    username: str
    email: str | None = None
    display_name: str
    avatar_url: str | None = None
    bio: str | None = None
    profile_visibility: str = "public"
    profile_background_url: str | None = None
    profile_gradient: ProfileGradient | None = None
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


class MfaDisableRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    code: str = Field(pattern=r"^\d{6}$")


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
