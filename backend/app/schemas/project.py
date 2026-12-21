from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.db.models.project import MEMBER_ROLES, PROJECT_CATEGORIES, PROJECT_STATES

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
    state: str = "published"
    # ``official`` projects are in the directory (``/p/<slug>``); ``personal`` and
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
    published_at: datetime | None = None
    updated_at: datetime | None = None


class ProjectDetailResponse(ProjectPublicResponse):
    """Project for its editors: everything public plus editable ids and membership."""

    tag_ids: list[str] = Field(default_factory=list)
    credit_id: str | None = None
    status_id: str | None = None
    collections: list[str] = Field(default_factory=list)
    # How the viewer may get a project into the official directory: direct | review | none.
    directory_access: str = "none"
    viewer_role: str | None = None
    created_at: datetime | None = None


class ProjectWriteRequest(BaseModel):
    """Editable content. Publication is changed separately (``/projects/{id}/state``)."""

    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=5000)
    slug: str | None = Field(default=None, max_length=120, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    tagline: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=50_000)
    category: str | None = None
    tag_ids: list[str] = Field(default_factory=list, max_length=24)
    bullets: list[str] = Field(default_factory=list, max_length=24)
    links: ProjectLinks = Field(default_factory=ProjectLinks)
    extra_links: list[ExtraLink] = Field(default_factory=list, max_length=12)
    # Credit and status labels are moderator-curated; owners may pick existing ones.
    creator_id: str | None = None
    status_id: str | None = None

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
    def validate_category(cls, value: str | None) -> str | None:
        if value in (None, ""):
            return None
        if value not in PROJECT_CATEGORIES:
            raise ValueError("Unknown category")
        return value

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


class CategoryCount(BaseModel):
    key: str
    count: int


class DirectoryMetaResponse(BaseModel):
    categories: list[CategoryCount] = Field(default_factory=list)
    tags: list[TaxonomyResponse] = Field(default_factory=list)
    credits: list[TaxonomyResponse] = Field(default_factory=list)
    statuses: list[TaxonomyResponse] = Field(default_factory=list)
    collections: list[CollectionResponse] = Field(default_factory=list)
    total: int = 0
