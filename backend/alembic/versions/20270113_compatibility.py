"""Which mod loaders and Minecraft versions projects work with.

Revision ID: 20270113_compatibility
Revises: 20270112_external_stars
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270113_compatibility"
down_revision: str | None = "20270112_external_stars"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for column in ("loaders", "game_versions"):
        op.add_column("projects", sa.Column(column, sa.JSON(), nullable=False, server_default="[]"))
        op.alter_column("projects", column, server_default=None)
    op.create_table(
        "project_compatibility",
        sa.Column(
            "project_id",
            sa.String(length=36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("loader", sa.String(length=24), primary_key=True),
        sa.Column("game_version", sa.String(length=24), primary_key=True),
    )
    op.create_index(
        "ix_project_compatibility_filter", "project_compatibility", ["loader", "game_version"]
    )
    # Modrinth's versions are read with the stats: look again soon, not in a day.
    op.execute("UPDATE projects SET stats_fetched_at = NULL WHERE modrinth_url IS NOT NULL")


def downgrade() -> None:
    op.drop_table("project_compatibility")
    op.drop_column("projects", "game_versions")
    op.drop_column("projects", "loaders")
