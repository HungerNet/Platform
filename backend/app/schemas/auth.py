from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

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


SIX_DIGITS = r"^\d{6}$"
# "abcde-fghjk" as shown; spaces, dashes and case are ignored when checking.
RECOVERY_CODE_FIELD = Field(default=None, min_length=10, max_length=24)


class SecondFactor(BaseModel):
    """An authenticator ``code`` or, in its place, one of the account's recovery codes."""

    code: str | None = Field(default=None, pattern=SIX_DIGITS)
    recovery_code: str | None = RECOVERY_CODE_FIELD

    @model_validator(mode="after")
    def require_a_factor(self) -> SecondFactor:
        if not self.code and not self.recovery_code:
            raise ValueError("Enter the code from your authenticator app or a recovery code")
        return self


class MfaRequest(SecondFactor, CredentialsRequest):
    pass


class MfaChallengeRequest(SecondFactor):
    challenge: str = Field(min_length=32, max_length=128)


class MfaSetupChallengeRequest(BaseModel):
    challenge: str = Field(min_length=32, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class EmailTokenRequest(BaseModel):
    """The token from an emailed link (its ``#token=`` fragment)."""

    token: str = Field(min_length=20, max_length=200)


class PasswordResetRequest(EmailTokenRequest):
    password: str = Field(max_length=128)

    @field_validator("password")
    @classmethod
    def validate_password_policy(cls, value: str) -> str:
        return validate_password(value)


class PasswordResetCheckResponse(BaseModel):
    username: str
    # False when the link adds a first password to an account that signs in with a provider.
    has_password: bool


class EmailConfirmedResponse(BaseModel):
    email: str
    # True when this confirmed a new address the account now uses, False for a first check.
    changed: bool


class SudoRequest(BaseModel):
    """Confirm who you are for Sudo Mode.

    First factor: ``password``, or ``email_code`` (sent by ``POST /auth/sudo/email-code`` to the
    verified address; for accounts without a password, or when it's forgotten). Accounts with
    two-factor on add ``code`` or ``recovery_code`` (step 2: the response to step 1 says
    ``mfa_required``). Accounts with an authenticator and no password send ``code`` (or
    ``recovery_code``) alone.
    """

    password: str | None = Field(default=None, min_length=1, max_length=128)
    email_code: str | None = Field(default=None, pattern=SIX_DIGITS)
    code: str | None = Field(default=None, pattern=SIX_DIGITS)
    recovery_code: str | None = RECOVERY_CODE_FIELD


class SudoStatusResponse(BaseModel):
    active: bool
    expires_at: datetime | None = None
    mfa_required: bool = False
    # False for passwordless (OAuth-only) accounts, which confirm with their authenticator
    # or an emailed code.
    password_required: bool = True
    # A code can be emailed instead of typing the password (verified address, email set up).
    email_code_available: bool = False
    # The account has a passkey, which confirms on its own (on hungernet.dev sites).
    passkey_available: bool = False


class PasskeyCredentialRequest(BaseModel):
    """What the browser made: ``PublicKeyCredential`` as JSON."""

    credential: dict[str, Any]

    @field_validator("credential")
    @classmethod
    def limit_size(cls, value: dict[str, Any]) -> dict[str, Any]:
        if len(json.dumps(value)) > 20_000:
            raise ValueError("Credential is too large")
        return value


class PasskeyRegisterRequest(PasskeyCredentialRequest):
    # Defaults to the browser and system, e.g. "Chrome on Windows".
    name: str | None = Field(default=None, max_length=80)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        return (value or "").strip() or None


class PasskeyRenameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Name is required")
        return value.strip()


class PasskeyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    # Synced by a password manager or platform account, rather than stuck on one device.
    backed_up: bool
    created_at: datetime
    last_used_at: datetime | None = None


class SudoEmailCodeResponse(BaseModel):
    email: str
    """The address the code went to, partly hidden."""
    expires_minutes: int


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
