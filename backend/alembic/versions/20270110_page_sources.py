"""A project's page can come from GitHub, Modrinth or PyPI.

Revision ID: 20270110_page_sources
Revises: 20270109_readme_sync
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270110_page_sources"
down_revision: str | None = "20270109_readme_sync"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("readme_source", sa.String(length=16), nullable=True))
    op.execute("UPDATE projects SET readme_source = 'github' WHERE readme_sync")
    op.drop_column("projects", "readme_sync")


def downgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("readme_sync", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column("projects", "readme_sync", server_default=None)
    # The others keep the text they have.
    op.execute("UPDATE projects SET readme_sync = true WHERE readme_source = 'github'")
    op.drop_column("projects", "readme_source")
