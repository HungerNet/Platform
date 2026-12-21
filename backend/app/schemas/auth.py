from __future__ import annotations

import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.security import validate_password


class RegisterRequest(BaseModel):
    """Local sign-up. The username is generated from ``display_name`` server-side."""

    email: str = Field(min_length=3, max_length=254)
    # Lengths are checked by the validators below so the form gets friendly messages.
    display_name: str = Field(max_length=120)
    password: str = Field(max_length=128)
    accept_terms: bool = Field(default=False, validate_default=True)
    """The person ticked "I agree to the terms of service and have read the privacy policy"."""

    @field_validator("accept_terms")
    @classmethod
    def require_terms(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Agree to the terms of service to create an account")
        return value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalized):
            raise ValueError("Enter a valid email address")
        return normalized

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Display name cannot be empty")
        return value

    @field_validator("password")
    @classmethod
    def validate_password_policy(cls, value: str) -> str:
        return validate_password(value)


class CredentialsRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class MfaRequest(CredentialsRequest):
    code: str = Field(pattern=r"^\d{6}$")


class MfaChallengeRequest(BaseModel):
    challenge: str = Field(min_length=32, max_length=128)
    code: str = Field(pattern=r"^\d{6}$")


class MfaSetupChallengeRequest(BaseModel):
    challenge: str = Field(min_length=32, max_length=128)


class SudoRequest(BaseModel):
    """Step 1: ``password`` only. Step 2 (accounts with MFA): ``password`` + ``code``.

    Accounts without a password (OAuth sign-in) confirm with an authenticator ``code`` alone.
    """

    password: str | None = Field(default=None, min_length=1, max_length=128)
    code: str | None = Field(default=None, pattern=r"^\d{6}$")


class SudoStatusResponse(BaseModel):
    active: bool
    expires_at: datetime | None = None
    mfa_required: bool = False
    # False for passwordless (OAuth-only) accounts, which confirm with their authenticator.
    password_required: bool = True


class SessionStatusResponse(BaseModel):
    authenticated: bool = False
    user: SessionUserResponse | None = None
    expires_at: str | None = Field(default=None, serialization_alias="expiresAt")


class SessionUserResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    username: str
    display_name: str = Field(serialization_alias="displayName")
    avatar_url: str | None = Field(default=None, serialization_alias="avatarUrl")
    permissions: list[str] = Field(default_factory=list)
    # The status the user selected (online/idle/dnd/invisible) and their custom status.
    presence: str = "online"
    custom_status: str | None = Field(default=None, serialization_alias="customStatus")
