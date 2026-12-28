"""Project categories are kept in the database, for moderators to change.

Revision ID: 20270111_project_categories
Revises: 20270110_page_sources
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270111_project_categories"
down_revision: str | None = "20270110_page_sources"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Those that were part of the code until now.
CATEGORIES = [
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

KNOWN = ", ".join(f"'{item['key']}'" for item in CATEGORIES)


def upgrade() -> None:
    table = op.create_table(
        "project_categories",
        sa.Column("key", sa.String(length=24), primary_key=True),
        sa.Column("name", sa.String(length=40), nullable=False, unique=True),
        sa.Column("icon", sa.String(length=24), nullable=False),
        sa.Column("heading", sa.String(length=80), nullable=True),
        sa.Column("description", sa.String(length=300), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
    )
    op.bulk_insert(table, [item | {"position": index} for index, item in enumerate(CATEGORIES)])
    _forget_others()
    op.create_foreign_key(
        "fk_projects_category",
        "projects",
        "project_categories",
        ["category"],
        ["key"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_projects_category", "projects", type_="foreignkey")
    _forget_others()
    op.drop_table("project_categories")


def _forget_others() -> None:
    op.execute(
        f"UPDATE projects SET category = NULL WHERE category NOT IN ({KNOWN})"  # noqa: S608
    )
