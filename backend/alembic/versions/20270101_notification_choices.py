"""Choices about notifications: per topic, per watched project, and release summaries.

Revision ID: 20270101_notification_choices
Revises: 20261231_automatic_badges
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270101_notification_choices"
down_revision: str | None = "20261231_automatic_badges"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(
            sa.Column("notification_preferences", sa.JSON(), nullable=False, server_default="{}")
        )
    with op.batch_alter_table("users") as batch:
        batch.alter_column("notification_preferences", existing_type=sa.JSON(), server_default=None)
    with op.batch_alter_table("project_watches") as batch:
        batch.add_column(sa.Column("email", sa.String(length=16), nullable=True))
        batch.add_column(sa.Column("versions", sa.String(length=16), nullable=True))
    op.create_table(
        "release_digest_items",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("release_id", sa.String(length=36), nullable=False),
        sa.Column("cadence", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["release_id"], ["project_releases.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "release_id"),
    )
    op.create_index("ix_release_digest_items_release_id", "release_digest_items", ["release_id"])
    op.create_index(
        "ix_release_digest_items_cadence_created_at",
        "release_digest_items",
        ["cadence", "created_at"],
    )


def downgrade() -> None:
    op.drop_table("release_digest_items")
    with op.batch_alter_table("project_watches") as batch:
        batch.drop_column("versions")
        batch.drop_column("email")
    with op.batch_alter_table("users") as batch:
        batch.drop_column("notification_preferences")
