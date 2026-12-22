"""Admin email: connections, senders, the outbox, suppressions, templates."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.config import APPLICATIONS
from app.db.models import EMAIL_CATEGORIES

_ADDRESS = re.compile(r"[^\s@<>,;\"]+@[^\s@<>,;\"]+\.[^\s@<>,;\"]+")
_HOST = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?")


def normalize_address(value: str) -> str:
    value = value.strip().lower()
    if len(value) > 254 or not _ADDRESS.fullmatch(value):
        raise ValueError("Enter a valid email address")
    return value


# Connections ---------------------------------------------------------------------------------


class TransportWrite(BaseModel):
    """A Cloudflare Email Service token, or any SMTP server.

    Secrets are write-only: leave them out to keep the stored ones.
    """

    name: str = Field(min_length=1, max_length=80)
    kind: Literal["cloudflare", "smtp"]
    enabled: bool = True
    api_token: str | None = Field(default=None, max_length=512)
    cloudflare_account_id: str | None = Field(default=None, pattern=r"^[0-9a-f]{32}$")
    # Cloudflare: which way to send first, and whether to try the other if it can't be reached.
    delivery_method: Literal["smtp", "api"] = "smtp"
    fallback_enabled: bool = True
    smtp_host: str | None = Field(default=None, max_length=255)
    smtp_port: int | None = Field(default=None, ge=1, le=65535)
    smtp_security: Literal["tls", "starttls", "none"] = "tls"
    smtp_username: str | None = Field(default=None, max_length=255)
    smtp_password: str | None = Field(default=None, max_length=512)

    @field_validator(
        "api_token", "cloudflare_account_id", "smtp_host", "smtp_username", mode="before"
    )
    @classmethod
    def strip(cls, value: object) -> object:
        return (value.strip() or None) if isinstance(value, str) else value

    @model_validator(mode="after")
    def check_kind(self) -> TransportWrite:
        if self.kind == "smtp":
            if not self.smtp_host or not _HOST.fullmatch(self.smtp_host):
                raise ValueError("Enter the SMTP server's host name")
            if self.smtp_port is None:
                raise ValueError("Enter the SMTP server's port")
        elif self.delivery_method == "api" and not self.cloudflare_account_id:
            raise ValueError("Sending through the API needs the Cloudflare account ID")
        return self


class TransportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    kind: str
    enabled: bool
    cloudflare_account_id: str | None
    delivery_method: str
    fallback_enabled: bool
    smtp_host: str | None
    smtp_port: int | None
    smtp_security: str | None
    smtp_username: str | None
    has_secret: bool
    sender_count: int
    last_verified_at: datetime | None
    last_used_at: datetime | None
    last_error: str | None
    created_at: datetime


class CheckStep(BaseModel):
    name: str
    ok: bool
    detail: str


class ConnectionCheck(BaseModel):
    ok: bool
    """At least one way of sending works."""
    steps: list[CheckStep]


class CloudflareInspectRequest(BaseModel):
    """Look at a pasted token (or a saved connection's) before saving it."""

    api_token: str | None = Field(default=None, max_length=512)
    transport_id: str | None = Field(default=None, max_length=36)
    account_id: str | None = Field(default=None, pattern=r"^[0-9a-f]{32}$")


class CloudflareAccount(BaseModel):
    id: str
    name: str


class CloudflareInspectResponse(BaseModel):
    ok: bool
    owner: str | None = None
    """"account" or "user" token."""
    expires_on: str | None = None
    account_id: str | None = None
    accounts: list[CloudflareAccount] = Field(default_factory=list)
    steps: list[CheckStep] = Field(default_factory=list)


class SendingDomain(BaseModel):
    zone_id: str
    zone_name: str
    tag: str | None
    """Cloudflare's id for the sending domain; missing when the zone isn't onboarded yet."""
    name: str
    enabled: bool
    created: str | None = None


class SendingDomainCreate(BaseModel):
    zone_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    name: str = Field(min_length=3, max_length=253)

    @field_validator("name")
    @classmethod
    def check_name(cls, value: str) -> str:
        value = value.strip().lower().rstrip(".")
        if not _HOST.fullmatch(value) or "." not in value:
            raise ValueError("Enter a domain name")
        return value


class DnsRecord(BaseModel):
    type: str | None
    name: str | None
    content: str | None
    priority: int | None = None
    ttl: int | None = None


# Senders -------------------------------------------------------------------------------------


class SenderWrite(BaseModel):
    transport_id: str = Field(max_length=36)
    address: str = Field(max_length=254)
    display_name: str = Field(min_length=1, max_length=120)
    reply_to: str | None = Field(default=None, max_length=254)
    # Empty lists mean any app / any kind of email.
    apps: list[str] = Field(default_factory=list, max_length=16)
    categories: list[str] = Field(default_factory=list, max_length=16)
    is_default: bool = False
    enabled: bool = True

    @field_validator("address")
    @classmethod
    def check_address(cls, value: str) -> str:
        return normalize_address(value)

    @field_validator("reply_to")
    @classmethod
    def check_reply_to(cls, value: str | None) -> str | None:
        return normalize_address(value) if value and value.strip() else None

    @field_validator("display_name")
    @classmethod
    def check_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("Enter the name people see")
        return value

    @field_validator("apps")
    @classmethod
    def check_apps(cls, value: list[str]) -> list[str]:
        if unknown := set(value) - set(APPLICATIONS):
            raise ValueError(f"Unknown app: {', '.join(sorted(unknown))}")
        return sorted(set(value))

    @field_validator("categories")
    @classmethod
    def check_categories(cls, value: list[str]) -> list[str]:
        if unknown := set(value) - set(EMAIL_CATEGORIES):
            raise ValueError(f"Unknown kind of email: {', '.join(sorted(unknown))}")
        return sorted(set(value))


class SenderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    transport_id: str
    address: str
    display_name: str
    reply_to: str | None
    apps: list[str]
    categories: list[str]
    is_default: bool
    enabled: bool
    created_at: datetime


class TestMessageRequest(BaseModel):
    to: str = Field(max_length=254)

    @field_validator("to")
    @classmethod
    def check_address(cls, value: str) -> str:
        return normalize_address(value)


# Settings and overview -----------------------------------------------------------------------


class EmailSettingsWrite(BaseModel):
    enabled: bool
    sign_in_alerts: bool
    error_alert_recipients: list[str] = Field(default_factory=list, max_length=10)
    retention_days: int = Field(ge=1, le=365)
    recipient_hourly_limit: int = Field(ge=1, le=500)

    @field_validator("error_alert_recipients")
    @classmethod
    def check_recipients(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(normalize_address(item) for item in value if item.strip()))


class EmailDay(BaseModel):
    day: str
    sent: int = 0
    failed: int = 0
    other: int = 0


class EmailOverview(BaseModel):
    available: bool
    """Mail can go out: switched on, with a sender for security emails."""
    problem: str | None
    """Why not, in a sentence."""
    worker_running: bool
    worker_last_run_at: datetime | None
    development_drop: bool
    settings: EmailSettingsWrite
    queued: int
    oldest_queued_at: datetime | None
    failed_last_day: int
    sent_last_day: int
    days: list[EmailDay]
    apps: dict[str, str]
    categories: dict[str, str]


# Outbox --------------------------------------------------------------------------------------


class EmailMessageResponse(BaseModel):
    """Bodies are never shown: they hold sign-in links and codes."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    created_at: datetime
    status: str
    category: str
    template: str
    app_id: str | None
    user_id: str | None
    to_address: str
    from_address: str | None
    subject: str
    provider: str | None
    provider_message_id: str | None
    attempts: int
    max_attempts: int
    next_attempt_at: datetime | None
    expires_at: datetime | None
    sent_at: datetime | None
    last_error: str | None


class EmailMessagePage(BaseModel):
    items: list[EmailMessageResponse]
    total: int
    limit: int
    offset: int


class SuppressionWrite(BaseModel):
    address: str = Field(max_length=254)
    note: str | None = Field(default=None, max_length=255)

    @field_validator("address")
    @classmethod
    def check_address(cls, value: str) -> str:
        return normalize_address(value)


class SuppressionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    address: str
    reason: str
    note: str | None
    created_at: datetime


class CloudflareSuppression(BaseModel):
    id: str
    email: str | None
    reason: str | None
    read_only: bool
    created_at: str | None
    expires_at: str | None
    note: str | None
    scope: str


class CloudflareSuppressionPage(BaseModel):
    items: list[CloudflareSuppression]
    next_cursor: str | None


class EmailTemplateResponse(BaseModel):
    key: str
    category: str
    description: str


class EmailPreview(BaseModel):
    subject: str
    html: str
    text: str


class ComposeRequest(BaseModel):
    """A message from staff. ``to`` takes usernames and email addresses."""

    to: list[str] = Field(min_length=1, max_length=50)
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=20_000)
    sender_id: str | None = Field(default=None, max_length=36)
    app_id: str | None = Field(default=None, max_length=32)

    @field_validator("subject", "body")
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Write something first")
        return value.strip()


class ComposeResult(BaseModel):
    to: str
    queued: bool
    problem: str | None = None
