"""Project directory, collections, ownership, and connected apps.

Turns the per-site publication catalog into the canonical HungerNet project directory:

* ``projects`` gains ``state``, ``category``, ``tagline``, ``body``, ``icon_url``,
  ``banner_url``, ``published_at`` and ``extra_links``.
* ``project_members`` records ownership (one owner) and maintainers.
* ``project_collections`` / ``project_collection_items`` replace ``project_publications``.
* ``app_grants`` remembers which first-party apps a user has signed in to.

Data migration (lossless; the downgrade reverses it):

* Every site that had publications becomes a collection with the same key and the same
  order (``hungernet`` -> "Featured", ``ifamished`` -> "iFamished").
* Projects published to ``hungernet`` become ``published`` (listed in the directory);
  projects published only elsewhere become ``unlisted`` (still shown in their collection,
  exactly as before); projects published nowhere become ``draft``.
* The earliest superuser account becomes the owner of every existing project. Existing
  creator labels are kept as the project's credit.
* Known seeded projects get a category. The Vigil project is added (published, featured).

Revision ID: 20261219_project_directory
Revises: 20261104_seed_projects
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa

from alembic import op

revision: str = "20261219_project_directory"
down_revision: str | None = "20261104_seed_projects"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_NAMESPACE = uuid.UUID("5b0f6a52-2f0c-4a77-9a3e-5f3d0b8f1c11")

COLLECTION_NAMES = {
    "hungernet": ("Featured", "Highlighted on the hungernet.dev home page."),
    "ifamished": ("iFamished", "Projects shown on ifamished.com."),
}
CATEGORIES = {
    "hungernet": "infrastructure",
    "hungerbridge": "mod",
    "hungerlib": "library",
    "mapres": "library",
    "optifine-for-fabric": "mod",
    "the-hunger-smp": "server",
    "mysticroot-smp": "server",
    "c2e": "library",
    "nerfed-smp": "server",
}
VIGIL = {
    "slug": "vigil",
    "title": "Vigil",
    "tagline": "Cheat detection and player analysis for Hypixel on Lunar Client 1.8.9.",
    "description": (
        "Watches the players around you, scores suspicious behaviour with evidence, and "
        "keeps a record of who you have checked. Windows, Lunar Client 1.8.9, Hypixel."
    ),
    "body": (
        "Vigil runs alongside Lunar Client 1.8.9 on Windows and analyses the players around "
        "you on Hypixel. Eleven checks (KillAura, Reach, AutoClicker, Velocity, AutoBlock, "
        "Speed, BHop, NoSlow and three scaffold checks) build a confidence score from "
        "recorded evidence, and Records keep track of players you have confirmed, are "
        "watching, or have exempted.\n\n"
        "Vigil sends no telemetry. The only network requests it makes are for the optional "
        "denickers."
    ),
    "bullets": [
        "Eleven evidence-backed checks",
        "Player profiles with an evidence timeline",
        "No telemetry",
    ],
    "website_url": "https://vigilclient.com",
    "github_url": "https://github.com/HungerNet/Vigil",
}


def _id(kind: str, name: str) -> str:
    return str(uuid.uuid5(_NAMESPACE, f"{kind}:{name}"))


def upgrade() -> None:
    now = datetime.now(UTC)
    with op.batch_alter_table("projects") as batch:
        batch.add_column(sa.Column("tagline", sa.String(length=200), nullable=True))
        batch.add_column(sa.Column("body", sa.Text(), nullable=True))
        batch.add_column(
            sa.Column("state", sa.String(length=16), nullable=False, server_default="draft")
        )
        batch.add_column(sa.Column("category", sa.String(length=24), nullable=True))
        batch.add_column(sa.Column("icon_url", sa.String(length=500), nullable=True))
        batch.add_column(sa.Column("banner_url", sa.String(length=500), nullable=True))
        batch.add_column(sa.Column("published_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(
            sa.Column("extra_links", sa.JSON(), nullable=False, server_default=sa.text("'[]'"))
        )
    op.create_index("ix_projects_state", "projects", ["state"])
    op.create_index("ix_projects_category", "projects", ["category"])

    op.create_table(
        "project_members",
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("project_id", "user_id"),
    )
    op.create_index("ix_project_members_user_id", "project_members", ["user_id"])
    op.create_table(
        "project_collections",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("key", sa.String(length=48), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_project_collections_key", "project_collections", ["key"], unique=True)
    op.create_table(
        "project_collection_items",
        sa.Column("collection_id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["collection_id"], ["project_collections.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("collection_id", "project_id"),
    )
    op.create_index(
        "ix_project_collection_items_project_id", "project_collection_items", ["project_id"]
    )
    op.create_table(
        "app_grants",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("client_id", sa.String(length=48), nullable=False),
        sa.Column("scope", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "client_id"),
    )

    bind = op.get_bind()
    publications = bind.execute(
        sa.text(
            "SELECT project_id, site, position, published_at FROM project_publications "
            "ORDER BY site, position"
        )
    ).all()

    # Collections: one per site that had publications (plus the two known sites).
    sites = sorted({row.site for row in publications} | set(COLLECTION_NAMES))
    collections = sa.table(
        "project_collections",
        sa.column("id"),
        sa.column("key"),
        sa.column("name"),
        sa.column("description"),
        sa.column("created_at"),
    )
    op.bulk_insert(
        collections,
        [
            {
                "id": _id("collection", site),
                "key": site,
                "name": COLLECTION_NAMES.get(site, (site, None))[0],
                "description": COLLECTION_NAMES.get(site, (site, None))[1],
                "created_at": now,
            }
            for site in sites
        ],
    )
    items = sa.table(
        "project_collection_items",
        sa.column("collection_id"),
        sa.column("project_id"),
        sa.column("position"),
        sa.column("added_at"),
    )
    if publications:
        op.bulk_insert(
            items,
            [
                {
                    "collection_id": _id("collection", row.site),
                    "project_id": row.project_id,
                    "position": row.position,
                    "added_at": row.published_at or now,
                }
                for row in publications
            ],
        )

    # States: listed on hungernet -> published; published elsewhere only -> unlisted.
    first_published: dict[str, datetime] = {}
    sites_by_project: dict[str, set[str]] = {}
    for row in publications:
        sites_by_project.setdefault(row.project_id, set()).add(row.site)
        stamp = row.published_at or now
        if row.project_id not in first_published or stamp < first_published[row.project_id]:
            first_published[row.project_id] = stamp
    for project_id, project_sites in sites_by_project.items():
        bind.execute(
            sa.text("UPDATE projects SET state = :state, published_at = :at WHERE id = :id"),
            {
                "state": "published" if "hungernet" in project_sites else "unlisted",
                "at": first_published[project_id],
                "id": project_id,
            },
        )
    for slug, category in CATEGORIES.items():
        bind.execute(
            sa.text("UPDATE projects SET category = :category WHERE slug = :slug"),
            {"category": category, "slug": slug},
        )

    # Ownership: the earliest superuser owns every existing project.
    owner_id = bind.execute(
        sa.text(
            "SELECT u.id FROM users u WHERE u.is_superuser = :true OR EXISTS ("
            "SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id "
            "WHERE ur.user_id = u.id AND r.key = 'superuser') ORDER BY u.created_at LIMIT 1"
        ),
        {"true": True},
    ).scalar()

    # Vigil joins the directory (and the featured collection) unless a project already uses
    # the slug.
    if bind.execute(sa.text("SELECT 1 FROM projects WHERE slug = 'vigil'")).first() is None:
        vigil_id = _id("project", "vigil")
        new_status = bind.execute(
            sa.text("SELECT id FROM project_statuses WHERE name = 'NEW'")
        ).scalar()
        bind.execute(
            sa.text(
                "INSERT INTO projects (id, slug, title, description, tagline, body, bullets, "
                "state, category, website_url, github_url, status_id, published_at, "
                "extra_links, created_at, updated_at) VALUES (:id, :slug, :title, "
                ":description, :tagline, :body, :bullets, 'published', 'tool', :website_url, "
                ":github_url, :status_id, :now, :extra_links, :now, :now)"
            ),
            {
                "id": vigil_id,
                "slug": VIGIL["slug"],
                "title": VIGIL["title"],
                "description": VIGIL["description"],
                "tagline": VIGIL["tagline"],
                "body": VIGIL["body"],
                "bullets": json.dumps(VIGIL["bullets"]),
                "website_url": VIGIL["website_url"],
                "github_url": VIGIL["github_url"],
                "status_id": new_status,
                "now": now,
                "extra_links": "[]",
            },
        )
        last = bind.execute(
            sa.text(
                "SELECT COALESCE(MAX(position), -1) FROM project_collection_items "
                "WHERE collection_id = :collection"
            ),
            {"collection": _id("collection", "hungernet")},
        ).scalar()
        bind.execute(
            sa.text(
                "INSERT INTO project_collection_items (collection_id, project_id, position, "
                "added_at) VALUES (:collection, :project, :position, :now)"
            ),
            {
                "collection": _id("collection", "hungernet"),
                "project": vigil_id,
                "position": (last if last is not None else -1) + 1,
                "now": now,
            },
        )

    if owner_id is not None:
        project_ids = bind.execute(sa.text("SELECT id FROM projects")).scalars().all()
        members = sa.table(
            "project_members",
            sa.column("project_id"),
            sa.column("user_id"),
            sa.column("role"),
            sa.column("created_at"),
        )
        if project_ids:
            op.bulk_insert(
                members,
                [
                    {"project_id": pid, "user_id": owner_id, "role": "owner", "created_at": now}
                    for pid in project_ids
                ],
            )

    op.drop_index("ix_project_publications_site", table_name="project_publications")
    op.drop_table("project_publications")


def downgrade() -> None:
    op.create_table(
        "project_publications",
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("site", sa.String(length=48), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("project_id", "site"),
        sa.UniqueConstraint("site", "project_id", name="uq_project_publication_site"),
    )
    op.create_index(
        "ix_project_publications_site", "project_publications", ["site"], unique=False
    )
    bind = op.get_bind()
    # Collections become publications again (only projects that were publicly visible).
    bind.execute(
        sa.text(
            "INSERT INTO project_publications (project_id, site, position, published_at) "
            "SELECT i.project_id, c.key, i.position, i.added_at "
            "FROM project_collection_items i "
            "JOIN project_collections c ON c.id = i.collection_id "
            "JOIN projects p ON p.id = i.project_id "
            "WHERE p.state IN ('published', 'unlisted')"
        )
    )
    op.drop_table("app_grants")
    op.drop_index(
        "ix_project_collection_items_project_id", table_name="project_collection_items"
    )
    op.drop_table("project_collection_items")
    op.drop_index("ix_project_collections_key", table_name="project_collections")
    op.drop_table("project_collections")
    op.drop_index("ix_project_members_user_id", table_name="project_members")
    op.drop_table("project_members")
    op.drop_index("ix_projects_category", table_name="projects")
    op.drop_index("ix_projects_state", table_name="projects")
    with op.batch_alter_table("projects") as batch:
        for column in (
            "extra_links",
            "published_at",
            "banner_url",
            "icon_url",
            "category",
            "state",
            "body",
            "tagline",
        ):
            batch.drop_column(column)
