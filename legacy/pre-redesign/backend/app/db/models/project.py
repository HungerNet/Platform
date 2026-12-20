"""Centralized project catalog.

A project is a single global entity. It is *published* to zero or more project-supported
sites (see ``PROJECT_SITES`` in ``app.core.config``); each publication carries its own
position so ordering is site-specific. Tags, creators and statuses are admin-managed
lookup tables shared by every site.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

# Supported link types. Deliberately closed: new types require a schema change.
PROJECT_LINK_TYPES = ("website", "github", "modrinth", "pypi")


def _now() -> datetime:
    return datetime.now(UTC)


class ProjectCreator(Base):
    __tablename__ = "project_creators"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class ProjectStatus(Base):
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


class ProjectPublication(Base):
    """Publishes a project to one site at a site-specific position."""

    __tablename__ = "project_publications"
    __table_args__ = (UniqueConstraint("site", "project_id", name="uq_project_publication_site"),)

    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    site: Mapped[str] = mapped_column(String(48), primary_key=True, index=True)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    published_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    bullets: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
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
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, nullable=False
    )

    creator: Mapped[ProjectCreator | None] = relationship(lazy="joined")
    status: Mapped[ProjectStatus | None] = relationship(lazy="joined")
    tag_links: Mapped[list[ProjectTagLink]] = relationship(
        cascade="all, delete-orphan",
        order_by=ProjectTagLink.position,
        lazy="selectin",
    )
    publications: Mapped[list[ProjectPublication]] = relationship(
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    @property
    def tags(self) -> list[ProjectTag]:
        return [link.tag for link in self.tag_links]
