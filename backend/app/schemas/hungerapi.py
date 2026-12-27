from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

from app.schemas.public import ProfilePerson
from app.services.hungerapi.bridge import SECRET, check_url
from app.services.hungerapi.scopes import SCOPES, Level, in_order, without_parts

MAX_DAYS = 3650
Days = Annotated[int, Field(ge=0, le=MAX_DAYS)]
Message = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]


def _one_line(value: str) -> str:
    return " ".join(value.split())


def _known(nodes: list[str]) -> list[str]:
    if unknown := set(nodes) - SCOPES.keys():
        raise ValueError(f"HungerAPI doesn't offer {', '.join(sorted(unknown))}")
    return in_order(nodes)


# What can be asked for -----------------------------------------------------------------------


class ScopeOffer(BaseModel):
    node: str
    group: str
    label: str
    description: str
    level: Level
    preselected: bool
    warning: str | None


class TierOffer(BaseModel):
    id: str
    name: str
    description: str | None
    level: Level
    # Requests at once and per second after that, 0 for no limit; null while nothing is connected.
    burst: int | None
    rps: int | None


class LifetimeOffer(BaseModel):
    days: Days
    level: Level


class Catalogue(BaseModel):
    """What anyone may know: it's on hungersmp.com."""

    open: bool
    api_url: str
    intro: str | None
    scopes: list[ScopeOffer]
    tiers: list[TierOffer]
    lifetimes: list[LifetimeOffer]
    max_tokens: int
    min_account_days: int
    min_reason_length: int
    require_verified_email: bool
    require_linked_player: bool
    collect_days: int
    # Scopes whose answer anyone can see on hungersmp.com.
    demo: list[str]


class DemoAnswer(BaseModel):
    path: str
    body: dict[str, Any]
    asked_at: datetime


# One's own requests and tokens ---------------------------------------------------------------


class AccessRequestCreate(BaseModel):
    name: str = Field(max_length=60)
    scopes: list[str] = Field(min_length=1, max_length=40)
    tier_id: str = Field(max_length=36)
    days: Days
    reason: Message | None = None

    @field_validator("name")
    @classmethod
    def named(cls, value: str) -> str:
        if not (value := _one_line(value)):
            raise ValueError("Say what the token is for")
        return value

    @field_validator("scopes")
    @classmethod
    def known(cls, value: list[str]) -> list[str]:
        return without_parts(_known(value))


class Granted(BaseModel):
    scopes: list[str]
    tier: str | None
    days: int


class AccessRequest(BaseModel):
    id: str
    name: str
    scopes: list[str]
    tier_id: str | None
    tier: str | None
    days: int
    reason: str | None
    status: str
    created_at: datetime
    decided_at: datetime | None
    # Approved by the settings, not by a person.
    automatic: bool
    message: str | None
    granted: Granted | None
    collect_until: datetime | None


class AccessToken(BaseModel):
    id: str
    token_id: str
    name: str
    scopes: list[str]
    tier_id: str | None
    tier: str | None
    burst: int | None
    rps: int | None
    created_at: datetime
    rotated_at: datetime | None
    expires_at: datetime | None
    ended_at: datetime | None
    end_reason: str | None
    # An ended token that the server couldn't be told about yet still works until then.
    still_works: bool
    # How it's used, as of ``usage_at``; null while the server hasn't said.
    usage_at: datetime | None
    last_used_at: datetime | None
    requests: int
    # Requests over its rate limit.
    limited: int
    # Whether the old secret can go on working for a while after it's replaced.
    can_overlap: bool


class SecretReplace(BaseModel):
    """How long the old secret goes on working: not at all if it got out."""

    keep_hours: int = Field(default=0, ge=0, le=168)


class CollectedToken(BaseModel):
    """The only time the secret is shown."""

    token: AccessToken
    token_secret: str
    api_url: str
    # Until when the secret before works too, after replacing it.
    old_secret_until: datetime | None = None


class Obstacle(BaseModel):
    code: str
    message: str


class MyAccess(BaseModel):
    catalogue: Catalogue
    # Why this account can't ask right now; empty when it can.
    obstacles: list[Obstacle]
    requests: list[AccessRequest]
    tokens: list[AccessToken]


# Admin ---------------------------------------------------------------------------------------


class AdminPerson(ProfilePerson):
    id: str


class AdminRequest(AccessRequest):
    user: AdminPerson
    granted_tier_id: str | None
    decided_by: AdminPerson | None
    # The scopes that weren't approved by themselves.
    reviewed_scopes: list[str]
    # To judge it by.
    account_created_at: datetime
    active_tokens: int
    earlier_requests: int
    players: list[str]


class AdminRequestPage(BaseModel):
    items: list[AdminRequest]
    total: int
    limit: int
    offset: int


class AdminToken(AccessToken):
    user: AdminPerson | None
    issuer: str | None


class AdminTokenPage(BaseModel):
    items: list[AdminToken]
    total: int
    limit: int
    offset: int


class Decision(BaseModel):
    approve: bool
    message: Message | None = None
    # What to grant instead of what was asked for.
    scopes: list[str] | None = Field(default=None, min_length=1, max_length=40)
    tier_id: str | None = Field(default=None, max_length=36)
    days: Days | None = None

    @field_validator("scopes")
    @classmethod
    def known(cls, value: list[str] | None) -> list[str] | None:
        return value and _known(value)


class EndToken(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]


class ScopeSetting(BaseModel):
    level: Level
    preselected: bool = False
    description: str | None = Field(default=None, max_length=200)

    @field_validator("description")
    @classmethod
    def tidy(cls, value: str | None) -> str | None:
        return _one_line(value or "") or None


class ScopeAdmin(ScopeOffer):
    default_description: str


class SettingsWrite(BaseModel):
    enabled: bool
    intro: str | None = Field(default=None, max_length=5000)
    scopes: dict[str, ScopeSetting]
    lifetimes: list[LifetimeOffer] = Field(min_length=1, max_length=8)
    max_tokens: int = Field(ge=1, le=50)
    max_pending: int = Field(ge=1, le=10)
    min_account_days: int = Field(ge=0, le=365)
    min_reason_length: int = Field(ge=1, le=500)
    require_verified_email: bool
    require_linked_player: bool
    wait_days: int = Field(ge=0, le=365)
    collect_days: int = Field(ge=1, le=90)
    expiry_notice_days: int = Field(ge=0, le=90)
    notify_reviewers: bool
    demo: bool = True

    @field_validator("intro")
    @classmethod
    def blank_is_none(cls, value: str | None) -> str | None:
        return (value or "").strip() or None

    @field_validator("scopes")
    @classmethod
    def known(cls, value: dict[str, ScopeSetting]) -> dict[str, ScopeSetting]:
        _known(list(value))
        return value

    @field_validator("lifetimes")
    @classmethod
    def once_each(cls, value: list[LifetimeOffer]) -> list[LifetimeOffer]:
        if len({item.days for item in value}) != len(value):
            raise ValueError("Each lifetime can be there once")
        # Shortest first, and "never" last.
        return sorted(value, key=lambda item: item.days or MAX_DAYS + 1)


class SettingsResponse(BaseModel):
    enabled: bool
    intro: str | None
    scopes: list[ScopeAdmin]
    lifetimes: list[LifetimeOffer]
    max_tokens: int
    max_pending: int
    min_account_days: int
    min_reason_length: int
    require_verified_email: bool
    require_linked_player: bool
    wait_days: int
    collect_days: int
    expiry_notice_days: int
    notify_reviewers: bool
    demo: bool
    updated_at: datetime


class ConnectionWrite(BaseModel):
    api_url: str = Field(max_length=255)
    bridge_url: str | None = Field(default=None, max_length=255)

    @field_validator("api_url")
    @classmethod
    def public(cls, value: str) -> str:
        return check_url(value)

    @field_validator("bridge_url")
    @classmethod
    def own(cls, value: str | None) -> str | None:
        return check_url(value) if value and value.strip() else None


class TierWrite(BaseModel):
    name: str = Field(max_length=40)
    description: str | None = Field(default=None, max_length=300)
    level: Level
    # What each token has for itself. Without, the policy of the tier's issuers decides.
    burst: int | None = Field(default=None, ge=1, le=10_000)
    rps: int | None = Field(default=None, ge=1, le=10_000)

    @model_validator(mode="after")
    def whole_speed(self) -> TierWrite:
        if (self.burst is None) != (self.rps is None):
            raise ValueError("Enter both numbers of the speed, or none")
        if self.burst is not None and self.rps is not None and self.burst < self.rps:
            raise ValueError("“At once” can't be less than “a second”")
        return self

    @field_validator("name")
    @classmethod
    def named(cls, value: str) -> str:
        if not (value := _one_line(value)):
            raise ValueError("Give the tier a name")
        return value

    @field_validator("description")
    @classmethod
    def tidy(cls, value: str | None) -> str | None:
        return _one_line(value or "") or None


class IssuerWrite(BaseModel):
    """A new issuer: its id and secret, or the pickup link that ``/hb token create`` prints."""

    # Null for all tiers that have a speed of their own.
    tier_id: str | None = Field(default=None, max_length=36)
    token_id: str | None = Field(default=None, max_length=128)
    token_secret: str | None = Field(default=None, max_length=200)
    pickup_link: str | None = Field(default=None, max_length=1000)

    @field_validator("token_secret")
    @classmethod
    def hex_secret(cls, value: str | None) -> str | None:
        value = (value or "").strip().lower()
        if value and not SECRET.fullmatch(value):
            raise ValueError("The secret is 64 hex characters")
        return value or None


class IssuerUpdate(BaseModel):
    """What isn't there stays. ``tier_id: null`` is all tiers."""

    tier_id: str | None = Field(default=None, max_length=36)
    enabled: bool | None = None


class IssuerResponse(BaseModel):
    id: str
    tier_id: str | None
    token_id: str
    enabled: bool
    policy: str | None
    burst: int | None
    rps: int | None
    allowed_ips: list[str] | None
    # The highest speed it can give each token for itself; null if they share its own.
    token_burst: int | None
    token_rps: int | None
    # Whether it can get a new secret without ending its tokens.
    can_renew: bool
    expires_at: datetime | None
    checked_at: datetime | None
    problem: str | None
    # Things that work, but not as well or as safely as they could.
    warnings: list[str]
    active_tokens: int
    capacity: int


class TierResponse(BaseModel):
    id: str
    name: str
    description: str | None
    level: Level
    position: int
    burst: int | None
    rps: int | None
    # Why nobody can get a token of this tier, or null.
    problem: str | None
    issuers: list[IssuerResponse]


class ConnectionResponse(BaseModel):
    api_url: str
    bridge_url: str | None
    tiers: list[TierResponse]
    # The issuers for all tiers.
    shared: list[IssuerResponse]
    # Whether players who used ``/link hide`` stay out of the API.
    hides_players: bool


class AdminOverview(BaseModel):
    """For the tabs and the forms: anyone who may see one of them gets it."""

    open: bool
    # Why nobody can ask, in a sentence, when that's not what the settings say.
    problem: str | None
    pending: int
    active_tokens: int
    scopes: list[ScopeAdmin]
    tiers: list[TierOffer]
    lifetimes: list[LifetimeOffer]


class TierOrder(BaseModel):
    ids: list[str] = Field(max_length=50)


RequestFilter = Literal["pending", "approved", "denied", "closed", "all"]
TokenFilter = Literal["active", "unused", "ended", "all"]
