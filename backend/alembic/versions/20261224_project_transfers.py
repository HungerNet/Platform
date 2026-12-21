"""Project ownership offers: the owner offers a project, the recipient accepts or declines.

New table: ``project_transfers`` (at most one open offer per project).

Revision ID: 20261224_project_transfers
Revises: 20261223_profiles
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261224_project_transfers"
down_revision: str | None = "20261223_profiles"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "project_transfers",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "project_id",
            sa.String(36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column(
            "from_user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "to_user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("message", sa.String(500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_project_transfers_from_user_id", "project_transfers", ["from_user_id"])
    op.create_index("ix_project_transfers_to_user_id", "project_transfers", ["to_user_id"])


def downgrade() -> None:
    op.drop_index("ix_project_transfers_to_user_id", table_name="project_transfers")
    op.drop_index("ix_project_transfers_from_user_id", table_name="project_transfers")
    op.drop_table("project_transfers")
