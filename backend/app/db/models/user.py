from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any
from uuid import uuid4

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, Index, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.models.identity import Identity
    from app.db.models.permission import Role, UserPermission
    from app.db.models.session import Session

USERNAME_RE = re.compile(r"[a-z0-9_]{1,64}")
PRESENCE_STATUSES = ("online", "idle", "dnd", "invisible")


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    username: Mapped[str] = mapped_column(String(69), unique=True, index=True, nullable=False)
    email: Mapped[str | None] = mapped_column(String(254), unique=True, index=True, nullable=True)
    # When the person proved they receive mail at ``email`` (a verification link, a password
    # reset, or a provider that vouches for the address). Mail other than the verification
    # itself only goes to verified addresses.
    email_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Which optional emails the person wants, by topic, and the rest of their choices about
    # notifications: ``{"site": {topic: bool}, "release_emails": "instant" | "daily" | "weekly",
    # "release_versions": "all" | "stable"}``. Only what they changed; defaults and meaning are in
    # ``services/topics.py``. Security notices can't be turned off.
    email_preferences: Mapped[dict[str, bool]] = mapped_column(JSON, default=dict, nullable=False)
    notification_preferences: Mapped[dict[str, Any]] = mapped_column(
        JSON, default=dict, nullable=False
    )
    password_hash: Mapped[str | None] = mapped_column(String(256), nullable=True)
    totp_secret: Mapped[str | None] = mapped_column(String(255), nullable=True)
    totp_secret_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    totp_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # The 30-second step of the last accepted authenticator code: a code is only accepted once.
    totp_last_step: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    avatar_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    bio: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    profile_visibility: Mapped[str] = mapped_column(String(20), default="public", nullable=False)
    # Profile customization: an uploaded background image XOR a two-colour gradient.
    profile_background_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    profile_gradient_start: Mapped[str | None] = mapped_column(String(7), nullable=True)
    profile_gradient_end: Mapped[str | None] = mapped_column(String(7), nullable=True)
    # Profile page: links (``[{kind, url, label}]``), a Markdown "About" section and an accent
    # colour. The ``show_*`` switches hide parts of the public profile (enforced by the API).
    profile_links: Mapped[list[dict[str, str]]] = mapped_column(JSON, default=list, nullable=False)
    profile_readme: Mapped[str | None] = mapped_column(Text, nullable=True)
    accent_color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    show_starred: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    show_teams: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    show_presence: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Presence: the status the user selected, an optional free-text (unicode/emoji) status,
    # an optional expiry for temporary invisibility, and the last detected user activity.
    presence_status: Mapped[str] = mapped_column(String(16), default="online", nullable=False)
    custom_status: Mapped[str | None] = mapped_column(String(128), nullable=True)
    invisible_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Which terms of service the account accepted, and when (see app/core/legal.py). Null for
    # accounts created before acceptance was recorded.
    terms_version: Mapped[str | None] = mapped_column(String(16), nullable=True)
    terms_accepted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # The privacy policy version this account has been shown (notice, not consent).
    privacy_version: Mapped[str | None] = mapped_column(String(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )

    @validates("username")
    def validate_username(self, _key: str, value: str) -> str:
        if not USERNAME_RE.fullmatch(value):
            raise ValueError("Username must be 1-64 lowercase letters, numbers, or underscores")
        return value

    @validates("presence_status")
    def validate_presence_status(self, _key: str, value: str) -> str:
        if value not in PRESENCE_STATUSES:
            raise ValueError("Unknown presence status")
        return value

    identities: Mapped[list[Identity]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    sessions: Mapped[list[Session]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    roles: Mapped[list[Role]] = relationship(back_populates="users", secondary="user_roles")
    permissions: Mapped[list[UserPermission]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


# Accounts are looked up by address whatever its case.
Index("ix_users_email_lower", func.lower(User.email))
