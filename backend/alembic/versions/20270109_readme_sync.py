"""Projects can show the README of their GitHub repository.

Revision ID: 20270109_readme_sync
Revises: 20270108_hungerapi_speeds
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270109_readme_sync"
down_revision: str | None = "20270108_hungerapi_speeds"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("readme_sync", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column("projects", "readme_sync", server_default=None)
    op.add_column(
        "projects", sa.Column("readme_checked_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("projects", sa.Column("readme_error", sa.String(length=300), nullable=True))


def downgrade() -> None:
    for column in ("readme_error", "readme_checked_at", "readme_sync"):
        op.drop_column("projects", column)
