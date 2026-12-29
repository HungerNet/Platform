"""Servers linked through the Feast & Famine mod, and what they last said about themselves.

Revision ID: 20270116_feast_and_famine
Revises: 20270115_loader_tags
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270116_feast_and_famine"
down_revision: str | None = "20270115_loader_tags"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "feast_and_famine_links",
        sa.Column(
            "server_id",
            sa.String(length=36),
            sa.ForeignKey("minecraft_servers.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("token_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("token_created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("snapshot", sa.JSON(), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("feast_and_famine_links")
