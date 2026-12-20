from __future__ import annotations

import re
from datetime import datetime

from pydantic import BaseModel, Field, field_validator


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
        if not re.fullmatch(r"https?://[^\s]+", value):
            raise ValueError("Links must be absolute http(s) URLs")
        return value


class NamedRecord(BaseModel):
    id: str
    name: str


class ProjectPublicResponse(BaseModel):
    """Shape consumed by site project pages (``GET /projects?site=``)."""

    id: str
    slug: str
    title: str
    description: str
    tags: list[str] = Field(default_factory=list)
    bullets: list[str] = Field(default_factory=list)
    links: dict[str, str] = Field(default_factory=dict)
    creator: str | None = None
    status: str | None = None


class ProjectPublicationResponse(BaseModel):
    site: str
    position: int


class ProjectAdminResponse(BaseModel):
    id: str
    slug: str
    title: str
    description: str
    tags: list[NamedRecord] = Field(default_factory=list)
    bullets: list[str] = Field(default_factory=list)
    links: ProjectLinks = Field(default_factory=ProjectLinks)
    creator: NamedRecord | None = None
    status: NamedRecord | None = None
    publications: list[ProjectPublicationResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ProjectWriteRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=5000)
    slug: str | None = Field(default=None, max_length=120, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    tag_ids: list[str] = Field(default_factory=list, max_length=24)
    bullets: list[str] = Field(default_factory=list, max_length=24)
    links: ProjectLinks = Field(default_factory=ProjectLinks)
    creator_id: str | None = None
    status_id: str | None = None
    sites: list[str] = Field(default_factory=list, max_length=16)

    @field_validator("title", "description")
    @classmethod
    def strip_required(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field is required")
        return value.strip()

    @field_validator("bullets")
    @classmethod
    def clean_bullets(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item and item.strip()]
        if any(len(item) > 300 for item in cleaned):
            raise ValueError("Bullets must be 300 characters or fewer")
        return cleaned


class ProjectOrderRequest(BaseModel):
    project_ids: list[str] = Field(max_length=500)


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


class ProjectSiteResponse(BaseModel):
    id: str
    name: str
