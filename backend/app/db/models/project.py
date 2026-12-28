"""Canonical project directory (published on hungernet.dev).

A project is a single global record with:

* a visibility ``state``: ``draft`` → ``published`` | ``unlisted`` → ``archived``, which the
  owner controls freely (a published project always appears on its owner's profile)
* a directory ``listing``: ``personal`` (profile only, ``/user/<owner>/<slug>``), ``requested``
  (submitted for the official directory, awaiting a moderator) or ``official`` (listed in the
  directory and search, ``/project/<slug>``). Becoming official is what permissions control.
* ownership through ``project_members`` (``owner`` / ``maintainer``); the owner can offer
  ownership to someone else (``project_transfers``), who accepts or declines it
* a ``category`` (``project_categories``), ordered tags, and optional credit / status labels
* curated, ordered ``collections`` that sites query (``hungernet`` featured, ``ifamished``)
* an optional ``team`` (see ``team.py``), a screenshot ``gallery``, ``releases``,
  ``stars``, profile ``pins``, ``reports`` and a moderator takedown, and cached ``stats``
  from linked GitHub / Modrinth projects

Product and creator sites never own project data: they read published projects (or a
collection) from this directory. ``GET /projects?site=<id>`` remains as a compatibility
alias for the collection of the same key.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    ColumnElement,
    Connection,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    Text,
    UniqueConstraint,
    case,
    event,
)
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.models.invitation import Invitation

# Supported link types. Deliberately closed: new types require a schema change.
PROJECT_LINK_TYPES = ("website", "github", "modrinth", "pypi")
PROJECT_STATES = ("draft", "published", "unlisted", "archived")
# States visible to the public by slug; only ``published`` is listed (profile, directory).
PUBLIC_STATES = ("published", "unlisted")
# Mod loaders and server software. In the order they're shown.
LOADERS = {
    "fabric": "Fabric",
    "neoforge": "NeoForge",
    "forge": "Forge",
    "quilt": "Quilt",
    "paper": "Paper",
    "purpur": "Purpur",
    "folia": "Folia",
    "spigot": "Spigot",
    "bukkit": "Bukkit",
    "sponge": "Sponge",
    "velocity": "Velocity",
    "waterfall": "Waterfall",
    "bungeecord": "BungeeCord",
    "datapack": "Data pack",
    "lunar": "Lunar Client",
    "legacy-fabric": "Legacy Fabric",
    "liteloader": "LiteLoader",
}
# Releases only: snapshots would bury them.
GAME_VERSION = re.compile(r"\d{1,3}(?:\.\d{1,3}){1,3}")
PROJECT_LISTINGS = ("personal", "requested", "official")
# What a new database starts with; moderators change them in Admin. The migration has its own copy.
DEFAULT_CATEGORIES = [
    {
        "key": "mod",
        "name": "Mod",
        "icon": "blocks",
        "heading": "Minecraft mods",
        "description": "Minecraft mods and modpacks from the HungerNet community, with downloads, "
        "release notes and source code.",
    },
    {
        "key": "client",
        "name": "Client",
        "icon": "monitor",
        "heading": "Minecraft clients",
        "description": "Minecraft clients from the HungerNet community, with downloads, release "
        "notes and source code.",
    },
    {
        "key": "server",
        "name": "Server",
        "icon": "server",
        "heading": "Minecraft servers",
        "description": "Minecraft servers run by the HungerNet community: what each is like and "
        "how to join.",
    },
    {
        "key": "library",
        "name": "Library",
        "icon": "library",
        "heading": "Libraries for developers",
        "description": "Open-source libraries by the HungerNet community for automating servers, "
        "building tools and more, with releases and source code.",
    },
    {
        "key": "tool",
        "name": "Tool",
        "icon": "wrench",
        "heading": "Minecraft tools",
        "description": "Tools for Minecraft players and server owners from the HungerNet "
        "community, with downloads, release notes and source code.",
    },
    {
        "key": "infrastructure",
        "name": "Infrastructure",
        "icon": "boxes",
        "heading": "Minecraft server infrastructure",
        "description": "What keeps Minecraft servers running: monitoring, automation and hosting "
        "projects from the HungerNet community.",
    },
    {
        "key": "website",
        "name": "Website",
        "icon": "globe",
        "heading": "Minecraft websites",
        "description": "Websites for Minecraft players and server owners, made by the HungerNet "
        "community.",
    },
    {
        "key": "other",
        "name": "Other",
        "icon": "package",
        "heading": "Other projects",
        "description": "Projects from the HungerNet community that fit no other category.",
    },
]
MEMBER_ROLES = ("owner", "maintainer")
RELEASE_CHANNELS = ("release", "beta", "alpha")
RELEASE_SOURCES = ("github", "modrinth")
README_SOURCES = ("github", "modrinth", "pypi")
REPORT_REASONS = ("spam", "malware", "copyright", "inappropriate", "impersonation", "other")
REPORT_STATUSES = ("open", "resolved", "dismissed")
# How long an ownership offer stays open before it lapses.
TRANSFER_DAYS = 14


def _now() -> datetime:
    return datetime.now(UTC)


class ProjectCategory(Base):
    """What kind of project it is. Each has a page in the directory."""

    __tablename__ = "project_categories"

    # In addresses (``/projects?category=mod``), so it never changes.
    key: Mapped[str] = mapped_column(String(24), primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    # One of ``CATEGORY_ICONS`` (schemas/project.py).
    icon: Mapped[str] = mapped_column(String(24), nullable=False)
    # What its page says; null: the sites make something of the name.
    heading: Mapped[str | None] = mapped_column(String(80), nullable=True)
    description: Mapped[str | None] = mapped_column(String(300), nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


@event.listens_for(ProjectCategory.__table__, "after_create")
def _add_default_categories(table: Table, connection: Connection, **_: object) -> None:
    """For databases made by ``create_all`` (tests); others get them from the migration."""
    connection.execute(
        table.insert(),
        [item | {"position": index} for index, item in enumerate(DEFAULT_CATEGORIES)],
    )


class ProjectCreator(Base):
    """Attribution label shown on a project (``credit``), e.g. a person without an account."""

    __tablename__ = "project_creators"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class ProjectStatus(Base):
    """Development status badge (NEW, INDEV, ...)."""

    __tablename__ = "project_statuses"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class ProjectTag(Base):
    __tablename__ = "project_tags"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class ProjectTagLink(Base):
    """Ordered tag assignment (tag order is part of the project's content)."""

    __tablename__ = "project_tag_links"

    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[str] = mapped_column(
        ForeignKey("project_tags.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    tag: Mapped[ProjectTag] = relationship(lazy="joined")


class ProjectMember(Base):
    """A user who can edit a project. Exactly one ``owner``; any number of maintainers."""

    __tablename__ = "project_members"

    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(16), default="maintainer", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )

    user = relationship("User", lazy="joined")


class ProjectCollection(Base):
    """A curated, ordered list of projects (featured lists, a creator's portfolio)."""

    __tablename__ = "project_collections"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    key: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )

    items: Mapped[list[ProjectCollectionItem]] = relationship(
        cascade="all, delete-orphan",
        order_by="ProjectCollectionItem.position",
        lazy="selectin",
    )


class ProjectCollectionItem(Base):
    __tablename__ = "project_collection_items"

    collection_id: Mapped[str] = mapped_column(
        ForeignKey("project_collections.id", ondelete="CASCADE"), primary_key=True
    )
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    added_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    # Short summary shown on cards (historically "description").
    description: Mapped[str] = mapped_column(Text, nullable=False)
    tagline: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Long-form Markdown shown on the project page.
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    bullets: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    state: Mapped[str] = mapped_column(String(16), default="draft", nullable=False, index=True)
    listing: Mapped[str] = mapped_column(String(16), default="personal", nullable=False, index=True)
    category: Mapped[str | None] = mapped_column(
        ForeignKey("project_categories.key", ondelete="SET NULL"), nullable=True, index=True
    )
    icon_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    banner_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    website_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    github_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    modrinth_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    pypi_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    creator_id: Mapped[str | None] = mapped_column(
        ForeignKey("project_creators.id", ondelete="SET NULL"), nullable=True
    )
    status_id: Mapped[str | None] = mapped_column(
        ForeignKey("project_statuses.id", ondelete="SET NULL"), nullable=True
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, nullable=False
    )

    category_details: Mapped[ProjectCategory | None] = relationship(lazy="joined", viewonly=True)
    creator: Mapped[ProjectCreator | None] = relationship(lazy="joined")
    status: Mapped[ProjectStatus | None] = relationship(lazy="joined")
    tag_links: Mapped[list[ProjectTagLink]] = relationship(
        cascade="all, delete-orphan",
        order_by=ProjectTagLink.position,
        lazy="selectin",
    )
    members: Mapped[list[ProjectMember]] = relationship(
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    collection_items: Mapped[list[ProjectCollectionItem]] = relationship(
        cascade="all, delete-orphan",
        lazy="selectin",
        overlaps="items",
    )
    # Extra flexible links (label + URL) beyond the closed set, e.g. documentation.
    extra_links: Mapped[list[dict[str, str]]] = mapped_column(JSON, default=list, nullable=False)
    team_id: Mapped[str | None] = mapped_column(
        ForeignKey("teams.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # Stars given here, and the GitHub stars and Modrinth followers of the project's links as of
    # the last ``stats``. Shown and sorted by together, as ``total_stars``.
    star_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    external_stars: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # What it works with, as chosen by its editors. See ``compatibility``.
    loaders: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    game_versions: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    # Its place in the directory, as arranged by moderators. Those without one come last.
    directory_position: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # A moderator's note to the owner about the directory listing (e.g. why it was declined).
    listing_note: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    # Moderator takedown: hidden everywhere public, whatever its state, until restored.
    taken_down_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    takedown_reason: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    # Cached numbers from linked sources (see ``project_stats``).
    stats: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    stats_fetched_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Where releases are imported from (``github`` or ``modrinth``, following that link), when
    # that was last tried, and what went wrong. See ``release_import``.
    release_source: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    releases_checked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # The repository or project the last successful import read; null until one succeeded.
    releases_imported_from: Mapped[str | None] = mapped_column(String(200), nullable=True)
    release_import_error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # Imported releases an editor deleted: they stay deleted.
    releases_ignored: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)

    # Where ``body`` comes from (``github``, ``modrinth`` or ``pypi``, following that link; null:
    # written here), when that was last looked at (null: as soon as possible), and what went
    # wrong. See ``readme_sync``.
    readme_source: Mapped[str | None] = mapped_column(String(16), nullable=True)
    readme_checked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    readme_error: Mapped[str | None] = mapped_column(String(300), nullable=True)

    @hybrid_property
    def total_stars(self) -> int:
        """External stars only count in the official directory: moderators check the links there,
        while a personal project could link to any popular repository."""
        external = self.external_stars if self.listing == "official" else 0
        return (self.star_count or 0) + (external or 0)

    @total_stars.inplace.expression
    @classmethod
    def _total_stars(cls) -> ColumnElement[int]:
        return cls.star_count + case((cls.listing == "official", cls.external_stars), else_=0)

    team = relationship("Team", lazy="joined")
    images: Mapped[list[ProjectImage]] = relationship(
        cascade="all, delete-orphan",
        order_by="ProjectImage.position",
        lazy="selectin",
    )
    # A pending ownership offer, if the owner has made one.
    transfer: Mapped[ProjectTransfer | None] = relationship(
        cascade="all, delete-orphan",
        lazy="selectin",
        back_populates="project",
    )
    invitations: Mapped[list[Invitation]] = relationship(
        cascade="all, delete-orphan", lazy="selectin", back_populates="project"
    )

    @property
    def tags(self) -> list[ProjectTag]:
        return [link.tag for link in self.tag_links]


class ProjectImage(Base):
    """A screenshot in a project's gallery (ordered)."""

    __tablename__ = "project_images"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    caption: Mapped[str | None] = mapped_column(String(200), nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class ProjectRelease(Base):
    """A version of a project, listed on its Releases page."""

    __tablename__ = "project_releases"
    __table_args__ = (
        UniqueConstraint("project_id", "external_id", name="uq_project_releases_external_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    version: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str | None] = mapped_column(String(160), nullable=True)
    # Markdown.
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    channel: Mapped[str] = mapped_column(String(16), default="release", nullable=False)
    download_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    author_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # Imported releases: which one it is at the source (``github:123``), and whether an editor
    # changed it here (imports leave those alone).
    external_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    edited: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    published_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, nullable=False
    )


class ProjectCompatibility(Base):
    """A mod loader and Minecraft version a project works with (``""``: not known), for the
    directory's filters. Made from the project by ``compatibility.index``."""

    __tablename__ = "project_compatibility"
    __table_args__ = (Index("ix_project_compatibility_filter", "loader", "game_version"),)

    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    loader: Mapped[str] = mapped_column(String(24), primary_key=True)
    game_version: Mapped[str] = mapped_column(String(24), primary_key=True)


class ProjectStar(Base):
    __tablename__ = "project_stars"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class ProjectPin(Base):
    """A project pinned to the top of a user's profile (ordered)."""

    __tablename__ = "project_pins"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class ProjectReport(Base):
    """A signed-in user's report about a project, for moderators to resolve."""

    __tablename__ = "project_reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    reporter_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    reason: Mapped[str] = mapped_column(String(24), nullable=False)
    details: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False, index=True)
    resolution_note: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    resolved_by_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    project: Mapped[Project] = relationship(lazy="joined")
    reporter = relationship("User", foreign_keys=[reporter_id], lazy="joined")


class ProjectTransfer(Base):
    """An owner's offer to hand a project to someone else. Nothing changes until the
    recipient accepts; the owner can withdraw it, and it lapses after ``TRANSFER_DAYS``.
    One open offer per project."""

    __tablename__ = "project_transfers"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    from_user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    to_user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    message: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    project: Mapped[Project] = relationship(back_populates="transfer", lazy="joined")
    from_user = relationship("User", foreign_keys=[from_user_id], lazy="joined")
    to_user = relationship("User", foreign_keys=[to_user_id], lazy="joined")
