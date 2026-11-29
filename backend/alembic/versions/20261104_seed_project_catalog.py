"""Seed the project catalog.

Seeds the projects that the HungerNet and iFamished sites previously hardcoded, so a fresh
environment renders the same project pages. Projects are global: shared projects appear
once and are published to both sites, each with its own order. Everything here is
editable afterwards in the admin app (/projects).

Revision ID: 20261104_seed_projects
Revises: 20261104_baseline
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa

from alembic import op

revision: str = "20261104_seed_projects"
down_revision: str | None = "20261104_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_NAMESPACE = uuid.UUID("5b0f6a52-2f0c-4a77-9a3e-5f3d0b8f1c11")


def _id(kind: str, name: str) -> str:
    return str(uuid.uuid5(_NAMESPACE, f"{kind}:{name}"))


CREATORS = ["iFamished", "Mystical_Tree_"]
STATUSES = ["NEW", "INDEV", "EVOLVING", "3RD PARTY"]

# slug, title, description, tags, bullets, links, creator, status
PROJECTS: list[dict] = [
    {
        "slug": "hungernet",
        "title": "HungerNet",
        "description": "My ecosystem! A central hub that connects all of my infrastructure, tools, libraries, and community projects. Also includes other HungerNet members' works.",
        "tags": ["Minecraft", "Discord"],
        "bullets": [
            "Unified source for everything HungerNet",
            "UX in mind",
            "Scalable architecture",
            "Zero-noise design",
        ],
        "links": {"website": "https://hungernet.dev"},
        "creator": None,
        "status": "EVOLVING",
    },
    {
        "slug": "hungerbridge",
        "title": "HungerBridge",
        "description": "A lightweight multiloader HTTP bridge for Minecraft servers. Provides secure run, log, and ping endpoints for automation, dashboards, and remote control.",
        "tags": ["Fabric", "Paper", "Purpur", "Folia"],
        "bullets": [
            "Secure /run, /log, /ping endpoints",
            "Zero-noise, automation-focused design",
            "Ideal for dashboards and remote control",
        ],
        "links": {
            "github": "https://github.com/iFamished/HungerBridge",
            "modrinth": "https://modrinth.com/project/hungerbridge",
        },
        "creator": "iFamished",
        "status": "INDEV",
    },
    {
        "slug": "hungerlib",
        "title": "HungerLib",
        "description": "A Python library mainly for interacting with Minecraft servers. Clients for command execution, log streaming, and server status polling.",
        "tags": ["Python", "Library", "API"],
        "bullets": [
            "Command execution and log streaming",
            "Pterodactyl Panel integration",
            "Clean API and codebase, ideal for automation and scripting",
            "Lightweight and easy to integrate",
        ],
        "links": {
            "github": "https://github.com/iFamished/HungerLib",
            "pypi": "https://pypi.org/project/hungerlib/",
        },
        "creator": "iFamished",
        "status": None,
    },
    {
        "slug": "mapres",
        "title": "MapRes",
        "description": "A fast, modern string mapping Python library designed with scalability in mind.",
        "tags": ["Python", "Utility"],
        "bullets": [
            "Optimized for speed and low memory usage",
            "Highly intuitive API for string mapping and transformation",
            "Supports large datamaps and complex mapping scenarios",
        ],
        "links": {
            "github": "https://github.com/iFamished/mapres",
            "pypi": "https://pypi.org/project/mapres/",
        },
        "creator": "iFamished",
        "status": None,
    },
    {
        "slug": "optifine-for-fabric",
        "title": "OptiFine for Fabric",
        "description": "A modern OptiFine alternative built natively for Fabric. Provides performance boosts, visual enhancements, and shader support where applicable.",
        "tags": ["Fabric", "Performance", "Shaders"],
        "bullets": ["Performance enhancements", "Visual improvements", "Shader support"],
        "links": {
            "github": "https://github.com/iFamished/optifine-for-fabric",
            "modrinth": "https://modrinth.com/project/optifine-for-fabric",
        },
        "creator": "iFamished",
        "status": None,
    },
    {
        "slug": "the-hunger-smp",
        "title": "The Hunger SMP",
        "description": "A semi-anarchy Minecraft server focused on performance and minimal rules. Powered by custom tooling including HungerBridge and HungerLib.",
        "tags": ["SMP", "Semi-Anarchy", "Performance"],
        "bullets": [
            "Minimal rules, high freedom",
            "Performance-tuned server environment",
            "Custom backend tooling",
        ],
        "links": {
            "website": "https://hungersmp.com/",
            "modrinth": "https://modrinth.com/server/the-hunger-smp",
        },
        "creator": "iFamished",
        "status": None,
    },
    {
        "slug": "mysticroot-smp",
        "title": "MysticRoot SMP",
        "description": "An Origins Minecraft server based on a friendly community. Powered by HungerNet infrastructure.",
        "tags": ["SMP", "Origins Mod", "Performance"],
        "bullets": ["Friendly community", "Origins mod", "Backed by HungerNet"],
        "links": {"website": "https://mysticaltree.net/mysticroot-smp/"},
        "creator": "Mystical_Tree_",
        "status": "NEW",
    },
    {
        "slug": "c2e",
        "title": "C2E",
        "description": "Console Command Engine: A powerful Python library for console-based commands.",
        "tags": ["Python", "Library", "Utility"],
        "bullets": [
            "Built for readability",
            "Works on Pterodactyl panels",
            "Lightweight and easy to integrate",
        ],
        "links": {
            "github": "https://github.com/iFamished/C2E",
            "pypi": "https://pypi.org/project/C2E/",
        },
        "creator": "iFamished",
        "status": "NEW",
    },
    {
        "slug": "nerfed-smp",
        "title": "Nerfed SMP",
        "description": "Assisting in the moderation and development of Nerfed SMP",
        "tags": ["Minecraft", "Discord"],
        "bullets": ["Powered by SparkedHost", "Unique modset", "New startup Minecraft server"],
        "links": {"website": "https://hungernet.dev"},
        "creator": None,
        "status": "3RD PARTY",
    },
]

# Site-specific ordering (matches the order each site rendered before the migration).
PUBLICATIONS = {
    "hungernet": [
        "hungerbridge",
        "hungerlib",
        "mapres",
        "optifine-for-fabric",
        "the-hunger-smp",
        "mysticroot-smp",
        "c2e",
    ],
    "ifamished": [
        "hungernet",
        "hungerbridge",
        "hungerlib",
        "mapres",
        "optifine-for-fabric",
        "the-hunger-smp",
        "c2e",
        "nerfed-smp",
    ],
}


def upgrade() -> None:
    now = datetime.now(UTC)
    creators = sa.table(
        "project_creators", sa.column("id"), sa.column("name"), sa.column("created_at")
    )
    statuses = sa.table(
        "project_statuses", sa.column("id"), sa.column("name"), sa.column("created_at")
    )
    tags = sa.table("project_tags", sa.column("id"), sa.column("name"), sa.column("created_at"))
    projects = sa.table(
        "projects",
        sa.column("id"),
        sa.column("slug"),
        sa.column("title"),
        sa.column("description"),
        sa.column("bullets", sa.JSON),
        sa.column("website_url"),
        sa.column("github_url"),
        sa.column("modrinth_url"),
        sa.column("pypi_url"),
        sa.column("creator_id"),
        sa.column("status_id"),
        sa.column("created_at"),
        sa.column("updated_at"),
    )
    tag_links = sa.table(
        "project_tag_links", sa.column("project_id"), sa.column("tag_id"), sa.column("position")
    )
    publications = sa.table(
        "project_publications",
        sa.column("project_id"),
        sa.column("site"),
        sa.column("position"),
        sa.column("published_at"),
    )

    op.bulk_insert(
        creators, [{"id": _id("creator", n), "name": n, "created_at": now} for n in CREATORS]
    )
    op.bulk_insert(
        statuses, [{"id": _id("status", n), "name": n, "created_at": now} for n in STATUSES]
    )
    tag_names = list(dict.fromkeys(tag for project in PROJECTS for tag in project["tags"]))
    op.bulk_insert(tags, [{"id": _id("tag", n), "name": n, "created_at": now} for n in tag_names])
    op.bulk_insert(
        projects,
        [
            {
                "id": _id("project", p["slug"]),
                "slug": p["slug"],
                "title": p["title"],
                "description": p["description"],
                "bullets": p["bullets"],
                **{
                    f"{kind}_url": p["links"].get(kind)
                    for kind in ("website", "github", "modrinth", "pypi")
                },
                "creator_id": _id("creator", p["creator"]) if p["creator"] else None,
                "status_id": _id("status", p["status"]) if p["status"] else None,
                "created_at": now,
                "updated_at": now,
            }
            for p in PROJECTS
        ],
    )
    op.bulk_insert(
        tag_links,
        [
            {"project_id": _id("project", p["slug"]), "tag_id": _id("tag", tag), "position": index}
            for p in PROJECTS
            for index, tag in enumerate(p["tags"])
        ],
    )
    op.bulk_insert(
        publications,
        [
            {
                "project_id": _id("project", slug),
                "site": site,
                "position": index,
                "published_at": now,
            }
            for site, slugs in PUBLICATIONS.items()
            for index, slug in enumerate(slugs)
        ],
    )


def downgrade() -> None:
    project_ids = [_id("project", p["slug"]) for p in PROJECTS]
    bind = op.get_bind()
    bind.execute(
        sa.text("DELETE FROM project_publications WHERE project_id IN :ids").bindparams(
            sa.bindparam("ids", expanding=True)
        ),
        {"ids": project_ids},
    )
    bind.execute(
        sa.text("DELETE FROM project_tag_links WHERE project_id IN :ids").bindparams(
            sa.bindparam("ids", expanding=True)
        ),
        {"ids": project_ids},
    )
    bind.execute(
        sa.text("DELETE FROM projects WHERE id IN :ids").bindparams(
            sa.bindparam("ids", expanding=True)
        ),
        {"ids": project_ids},
    )
