"""GitHub stars and Modrinth followers count towards a project's stars.

Revision ID: 20270112_external_stars
Revises: 20270111_project_categories
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270112_external_stars"
down_revision: str | None = "20270111_project_categories"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "projects", sa.Column("external_stars", sa.Integer(), nullable=False, server_default="0")
    )
    op.alter_column("projects", "external_stars", server_default=None)
    # Start with the numbers that are already cached.
    projects = sa.table(
        "projects", sa.column("id"), sa.column("stats", sa.JSON()), sa.column("external_stars")
    )
    connection = op.get_bind()
    for project_id, stats in connection.execute(sa.select(projects.c.id, projects.c.stats)).all():
        stats = stats or {}
        counts = (
            (stats.get("github") or {}).get("stars"),
            (stats.get("modrinth") or {}).get("followers"),
        )
        if stars := sum(count for count in counts if isinstance(count, int)):
            connection.execute(
                projects.update().where(projects.c.id == project_id).values(external_stars=stars)
            )


def downgrade() -> None:
    op.drop_column("projects", "external_stars")
