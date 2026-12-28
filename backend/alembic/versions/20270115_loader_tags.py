"""Tags such as "Fabric" become what projects work with.

They were ordinary tags before loaders had a field of their own.

Revision ID: 20270115_loader_tags
Revises: 20270114_directory_order
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270115_loader_tags"
down_revision: str | None = "20270114_directory_order"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Tag name, in lower case -> loader.
LOADERS = {
    "fabric": "fabric",
    "neoforge": "neoforge",
    "forge": "forge",
    "quilt": "quilt",
    "paper": "paper",
    "purpur": "purpur",
    "folia": "folia",
    "spigot": "spigot",
    "bukkit": "bukkit",
    "sponge": "sponge",
    "velocity": "velocity",
    "waterfall": "waterfall",
    "bungeecord": "bungeecord",
    "datapack": "datapack",
    "data pack": "datapack",
    "lunar client": "lunar",
    "legacy fabric": "legacy-fabric",
    "liteloader": "liteloader",
}

projects = sa.table("projects", sa.column("id", sa.String), sa.column("loaders", sa.JSON))
tags = sa.table("project_tags", sa.column("id", sa.String), sa.column("name", sa.String))
links = sa.table(
    "project_tag_links", sa.column("project_id", sa.String), sa.column("tag_id", sa.String)
)
index = sa.table(
    "project_compatibility",
    sa.column("project_id", sa.String),
    sa.column("loader", sa.String),
    sa.column("game_version", sa.String),
)


def upgrade() -> None:
    db = op.get_bind()
    found = {
        row.id: LOADERS[row.name.lower()]
        for row in db.execute(sa.select(tags.c.id, tags.c.name))
        if row.name.lower() in LOADERS
    }
    if not found:
        return
    tagged: dict[str, set[str]] = {}
    for row in db.execute(sa.select(links).where(links.c.tag_id.in_(found))):
        tagged.setdefault(row.project_id, set()).add(found[row.tag_id])
    for project_id, loaders in tagged.items():
        chosen = db.scalar(sa.select(projects.c.loaders).where(projects.c.id == project_id)) or []
        added = [key for key in dict.fromkeys(LOADERS.values()) if key in loaders - set(chosen)]
        if not added:
            continue
        db.execute(
            projects.update().where(projects.c.id == project_id).values(loaders=[*chosen, *added])
        )
        # For the filter. Any versions are filled in when the project is next saved.
        known = set(
            db.scalars(
                sa.select(index.c.loader).where(
                    index.c.project_id == project_id, index.c.game_version == ""
                )
            )
        )
        for key in added:
            if key not in known:
                db.execute(
                    index.insert().values(project_id=project_id, loader=key, game_version="")
                )
    db.execute(links.delete().where(links.c.tag_id.in_(found)))
    db.execute(tags.delete().where(tags.c.id.in_(found)))


def downgrade() -> None:
    """The loaders stay; the tags can be made again."""
