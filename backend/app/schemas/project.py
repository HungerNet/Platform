from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.db.models.project import (
    GAME_VERSION,
    LOADERS,
    MEMBER_ROLES,
    PROJECT_STATES,
    RELEASE_CHANNELS,
    REPORT_REASONS,
)

_URL = re.compile(r"https?://[^\s]+")


class ProjectLinks(BaseModel):
    """Fixed set of supported link types. Empty values are omitted from public payloads."""

    website: str | None = Field(default=None, max_length=500)
    github: str | None = Field(default=None, max_length=500)
    modrinth: str | None = Field(default=None, max_length=500)
    pypi: str | None = Field(default=None, max_length=500)

    @field_validator("website", "github", "modrinth", "pypi")
    @classmethod
    def validate_url(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        value = value.strip()
        if not _URL.fullmatch(value):
            raise ValueError("Links must be absolute http(s) URLs")
        return value


class ExtraLink(BaseModel):
    label: str = Field(min_length=1, max_length=40)
    url: str = Field(min_length=1, max_length=500)

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        value = value.strip()
        if not _URL.fullmatch(value):
            raise ValueError("Links must be absolute http(s) URLs")
        return value


class NamedRecord(BaseModel):
    id: str
    name: str


class ProjectPerson(BaseModel):
    username: str
    display_name: str
    avatar_url: str | None = None
    role: str = "owner"


def _optional_url(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    value = value.strip()
    if not _URL.fullmatch(value):
        raise ValueError("Links must be absolute http(s) URLs")
    return value


def _optional_text(value: str | None) -> str | None:
    return value.strip() or None if value is not None else None


class TeamRef(BaseModel):
    slug: str
    name: str


class ProjectImageResponse(BaseModel):
    id: str
    url: str
    caption: str | None = None


class LoaderRef(BaseModel):
    key: str
    name: str


class Compatibility(BaseModel):
    """What a project works with, from its editors and from Modrinth."""

    loaders: list[LoaderRef] = Field(default_factory=list)
    # Newest first.
    game_versions: list[str] = Field(default_factory=list)


class ProjectPublicResponse(BaseModel):
    """Public project shape (directory, project pages, product and creator sites).

    ``creator`` is the attribution shown on cards: the credit label when one is set,
    otherwise the owner's display name. It is kept for older clients.
    """

    id: str
    slug: str
    title: str
    description: str
    tagline: str | None = None
    body: str | None = None
    category: str | None = None
    category_name: str | None = None
    state: str = "published"
    # ``official`` projects are in the directory (``/project/<slug>``); ``personal`` and
    # ``requested`` ones live on their owner's profile (``/user/<owner>/<slug>``).
    listing: str = "official"
    icon_url: str | None = None
    banner_url: str | None = None
    tags: list[str] = Field(default_factory=list)
    bullets: list[str] = Field(default_factory=list)
    links: dict[str, str] = Field(default_factory=dict)
    extra_links: list[ExtraLink] = Field(default_factory=list)
    creator: str | None = None
    credit: str | None = None
    status: str | None = None
    owners: list[ProjectPerson] = Field(default_factory=list)
    team: TeamRef | None = None
    star_count: int = 0
    # The versions are on the project's page only, not in lists.
    compatibility: Compatibility | None = None
    gallery: list[ProjectImageResponse] = Field(default_factory=list)
    published_at: datetime | None = None
    updated_at: datetime | None = None


class ProjectRef(BaseModel):
    id: str
    slug: str
    title: str
    listing: str = "personal"
    icon_url: str | None = None


class ProjectTransferResponse(BaseModel):
    """An open ownership offer. ``project`` is included for the recipient's inbox."""

    id: str
    project: ProjectRef
    from_user: ProjectPerson
    to_user: ProjectPerson
    message: str | None = None
    created_at: datetime
    expires_at: datetime


class ProjectTransferInbox(BaseModel):
    incoming: list[ProjectTransferResponse] = Field(default_factory=list)
    outgoing: list[ProjectTransferResponse] = Field(default_factory=list)


class ProjectTransferRequest(BaseModel):
    username: str = Field(min_length=1, max_length=69)
    message: str | None = Field(default=None, max_length=500)

    @field_validator("message")
    @classmethod
    def clean_message(cls, value: str | None) -> str | None:
        return _optional_text(value)


class ProjectInvitation(ProjectPerson):
    """Someone who hasn't answered yet."""

    expires_at: datetime


class ReadmeSyncRequest(BaseModel):
    source: Literal["github", "modrinth", "pypi"] | None


class ReadmeSyncResponse(BaseModel):
    """Where the page's text comes from; ``null`` when it's written here."""

    source: str | None = None
    # The sources the project's links allow.
    available: list[str] = Field(default_factory=list)
    checked_at: datetime | None = None
    error: str | None = None


class ProjectDetailResponse(ProjectPublicResponse):
    """Project for its editors: everything public plus editable ids and membership."""

    tag_ids: list[str] = Field(default_factory=list)
    # What the editors chose; ``compatibility`` has Modrinth's too.
    loaders: list[str] = Field(default_factory=list)
    game_versions: list[str] = Field(default_factory=list)
    credit_id: str | None = None
    status_id: str | None = None
    collections: list[str] = Field(default_factory=list)
    # How the viewer may get a project into the official directory: direct | review | none.
    directory_access: str = "none"
    viewer_role: str | None = None
    # Owners and moderators; not a team's admins.
    can_delete: bool = False
    created_at: datetime | None = None
    # Moderator feedback, shown to the project's editors only.
    listing_note: str | None = None
    taken_down_at: datetime | None = None
    takedown_reason: str | None = None
    # The open ownership offer, shown to the owner (and moderators) only.
    pending_transfer: ProjectTransferResponse | None = None
    # People asked to maintain it, shown to the owner (and moderators) only.
    invitations: list[ProjectInvitation] = Field(default_factory=list)
    readme: ReadmeSyncResponse = Field(default_factory=ReadmeSyncResponse)


class ProjectWriteRequest(BaseModel):
    """Editable content. Publication is changed separately (``/projects/{id}/state``)."""

    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=5000)
    slug: str | None = Field(default=None, max_length=120, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    tagline: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=50_000)
    category: str | None = Field(default=None, max_length=24)
    tag_ids: list[str] = Field(default_factory=list, max_length=24)
    bullets: list[str] = Field(default_factory=list, max_length=24)
    links: ProjectLinks = Field(default_factory=ProjectLinks)
    extra_links: list[ExtraLink] = Field(default_factory=list, max_length=12)
    # Credit and status labels are moderator-curated; owners may pick existing ones.
    creator_id: str | None = None
    status_id: str | None = None
    # Mod loaders and Minecraft versions; left as they are when not sent.
    loaders: list[str] | None = Field(default=None, max_length=24)
    game_versions: list[str] | None = Field(default=None, max_length=200)

    @field_validator("loaders")
    @classmethod
    def validate_loaders(cls, value: list[str] | None) -> list[str] | None:
        if value and any(key not in LOADERS for key in value):
            raise ValueError("Unknown mod loader")
        return value

    @field_validator("game_versions")
    @classmethod
    def validate_game_versions(cls, value: list[str] | None) -> list[str] | None:
        for version in value or []:
            if not GAME_VERSION.fullmatch(version):
                raise ValueError(f"{version[:24]} isn't a Minecraft version like 1.21.4")
        return value

    @field_validator("title", "description")
    @classmethod
    def strip_required(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field is required")
        return value.strip()

    @field_validator("tagline", "body")
    @classmethod
    def strip_optional(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @field_validator("category")
    @classmethod
    def empty_category(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("bullets")
    @classmethod
    def clean_bullets(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item and item.strip()]
        if any(len(item) > 300 for item in cleaned):
            raise ValueError("Bullets must be 300 characters or fewer")
        return cleaned


class ProjectStateRequest(BaseModel):
    state: str

    @field_validator("state")
    @classmethod
    def validate_state(cls, value: str) -> str:
        if value not in PROJECT_STATES:
            raise ValueError("Unknown state")
        return value


class ProjectListingRequest(BaseModel):
    """Owners ask for ``official`` (granted, or queued for review) or return to ``personal``.
    Moderators use the same body to approve (``official``) or decline (``personal``)."""

    listing: Literal["personal", "official"]
    # Moderators only: a note for the owner (why a request was declined, or a listing removed).
    note: str | None = Field(default=None, max_length=1000)

    _strip_note = field_validator("note")(lambda value: _optional_text(value))


class ProjectTeamRequest(BaseModel):
    """Move a project into a team (its slug) or out of one (``null``)."""

    team: str | None = Field(default=None, max_length=48)


class ReleaseWriteRequest(BaseModel):
    version: str = Field(min_length=1, max_length=64)
    title: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=20_000)
    channel: str = "release"
    download_url: str | None = Field(default=None, max_length=500)
    published_at: datetime | None = None

    @field_validator("version")
    @classmethod
    def strip_version(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Version is required")
        return value.strip()

    @field_validator("title", "notes")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return _optional_text(value)

    @field_validator("channel")
    @classmethod
    def validate_channel(cls, value: str) -> str:
        if value not in RELEASE_CHANNELS:
            raise ValueError("Unknown channel")
        return value

    @field_validator("download_url")
    @classmethod
    def validate_download(cls, value: str | None) -> str | None:
        return _optional_url(value)


class ReleaseResponse(BaseModel):
    id: str
    version: str
    title: str | None = None
    notes: str | None = None
    channel: str = "release"
    download_url: str | None = None
    published_at: datetime
    updated_at: datetime | None = None
    # ``github`` or ``modrinth`` for an imported release.
    source: str | None = None


class ReleaseSourceRequest(BaseModel):
    source: Literal["github", "modrinth"] | None


class ReleaseSourceResponse(BaseModel):
    """Where a project's releases come from, for its editors."""

    source: str | None = None
    # The sources its links allow.
    available: list[str] = Field(default_factory=list)
    checked_at: datetime | None = None
    error: str | None = None


class WatchRequest(BaseModel):
    """Choices for this project alone; ``null`` follows the person's own settings."""

    email: Literal["instant", "daily", "weekly", "off"] | None = None
    versions: Literal["all", "stable"] | None = None


class WatchResponse(BaseModel):
    watching: bool
    email: str | None = None
    versions: str | None = None
    # What ``null`` comes to: the person's own settings. ``off`` turns every project's off.
    default_email: str
    default_versions: str


class WatchedProject(BaseModel):
    project: ProjectRef
    email: str | None = None
    versions: str | None = None


class ImageCaptionRequest(BaseModel):
    caption: str | None = Field(default=None, max_length=200)

    _strip = field_validator("caption")(lambda value: _optional_text(value))


class IdOrderRequest(BaseModel):
    ids: list[str] = Field(max_length=100)


class StarResponse(BaseModel):
    starred: bool
    star_count: int


class PinsRequest(BaseModel):
    project_ids: list[str] = Field(max_length=6)


class ReportRequest(BaseModel):
    reason: str
    details: str | None = Field(default=None, max_length=2000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        if value not in REPORT_REASONS:
            raise ValueError("Unknown reason")
        return value

    _strip = field_validator("details")(lambda value: _optional_text(value))


class ReportProject(BaseModel):
    id: str
    slug: str
    title: str
    state: str
    listing: str
    taken_down: bool = False
    owners: list[ProjectPerson] = Field(default_factory=list)
    team: TeamRef | None = None


class ReportResponse(BaseModel):
    id: str
    reason: str
    details: str | None = None
    status: str
    resolution_note: str | None = None
    reporter: str | None = None
    created_at: datetime
    resolved_at: datetime | None = None
    project: ReportProject


class ReportResolveRequest(BaseModel):
    status: Literal["resolved", "dismissed"]
    note: str | None = Field(default=None, max_length=1000)

    _strip = field_validator("note")(lambda value: _optional_text(value))


class TakedownRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=1000)
    # Resolve the project's open reports at the same time.
    resolve_reports: bool = True


class SourceStats(BaseModel):
    url: str
    stars: int | None = None
    forks: int | None = None
    downloads: int | None = None
    followers: int | None = None
    latest_version: str | None = None
    latest_published_at: str | None = None


class ProjectStatsResponse(BaseModel):
    github: SourceStats | None = None
    modrinth: SourceStats | None = None
    fetched_at: datetime | None = None


class ProjectMemberRequest(BaseModel):
    username: str = Field(min_length=1, max_length=69)
    role: str = "maintainer"

    @field_validator("role")
    @classmethod
    def validate_role(cls, value: str) -> str:
        if value not in MEMBER_ROLES:
            raise ValueError("Unknown member role")
        return value


class ProjectOwnerTransferRequest(BaseModel):
    username: str = Field(min_length=1, max_length=69)


class ProjectOrderRequest(BaseModel):
    project_ids: list[str] = Field(max_length=500)


class CollectionWriteRequest(BaseModel):
    key: str = Field(min_length=1, max_length=48, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class CollectionResponse(BaseModel):
    id: str
    key: str
    name: str
    description: str | None = None
    project_ids: list[str] = Field(default_factory=list)


class CollectionPublicResponse(BaseModel):
    key: str
    name: str
    description: str | None = None
    projects: list[ProjectPublicResponse] = Field(default_factory=list)


class TaxonomyWriteRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Name is required")
        return value.strip()


class TaxonomyResponse(BaseModel):
    id: str
    name: str
    project_count: int = 0


# Drawn by ``CATEGORY_ICONS`` in packages/ui/src/CategoryIcon.tsx; keep the two in step.
CATEGORY_ICONS = (
    "blocks",
    "monitor",
    "server",
    "library",
    "wrench",
    "boxes",
    "globe",
    "package",
    "puzzle",
    "gamepad",
    "terminal",
    "bot",
    "plug",
    "cpu",
    "database",
    "palette",
    "image",
    "map",
    "book",
    "code",
    "swords",
    "shield",
    "music",
    "phone",
)


class CategoryUpdateRequest(BaseModel):
    name: str = Field(max_length=40)
    icon: str
    heading: str | None = Field(default=None, max_length=80)
    description: str | None = Field(default=None, max_length=300)

    @field_validator("name")
    @classmethod
    def named(cls, value: str) -> str:
        if not (value := " ".join(value.split())):
            raise ValueError("Name is required")
        return value

    @field_validator("icon")
    @classmethod
    def known_icon(cls, value: str) -> str:
        if value not in CATEGORY_ICONS:
            raise ValueError("Pick one of the icons")
        return value

    @field_validator("heading", "description")
    @classmethod
    def one_line(cls, value: str | None) -> str | None:
        return " ".join(value.split()) or None if value is not None else None


class CategoryCreateRequest(CategoryUpdateRequest):
    key: str = Field(max_length=24, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

    @field_validator("key")
    @classmethod
    def not_reserved(cls, value: str) -> str:
        # The sites' filters and forms use these for "any" and "no category".
        if value in ("all", "none"):
            raise ValueError("That address is reserved")
        return value


class CategoryOrderRequest(BaseModel):
    keys: list[str] = Field(max_length=200)


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    name: str
    icon: str
    heading: str | None = None
    description: str | None = None


class CategoryAdminResponse(CategoryResponse):
    # In any state.
    project_count: int = 0


class CategoryCount(CategoryResponse):
    # Those in the directory.
    count: int = 0


class LoaderCount(LoaderRef):
    count: int = 0


class DirectoryMetaResponse(BaseModel):
    # Every loader, with how many projects in the directory work with it.
    loaders: list[LoaderCount] = Field(default_factory=list)
    # The Minecraft versions those projects work with, newest first.
    game_versions: list[str] = Field(default_factory=list)
    categories: list[CategoryCount] = Field(default_factory=list)
    tags: list[TaxonomyResponse] = Field(default_factory=list)
    credits: list[TaxonomyResponse] = Field(default_factory=list)
    statuses: list[TaxonomyResponse] = Field(default_factory=list)
    collections: list[CollectionResponse] = Field(default_factory=list)
    total: int = 0
