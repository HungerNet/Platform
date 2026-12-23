"""Invitations to teams and projects, and when a Minecraft player stopped being hidden.

Revision ID: 20270102_invitations
Revises: 20270101_notification_choices
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270102_invitations"
down_revision: str | None = "20270101_notification_choices"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "invitations",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("team_id", sa.String(length=36), nullable=True),
        sa.Column("project_id", sa.String(length=36), nullable=True),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("invited_by_id", sa.String(length=36), nullable=True),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invited_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("team_id", "user_id", name="uq_invitations_team_id_user_id"),
        sa.UniqueConstraint("project_id", "user_id", name="uq_invitations_project_id_user_id"),
        sa.CheckConstraint(
            "(team_id IS NULL) <> (project_id IS NULL)", name="ck_invitations_one_target"
        ),
    )
    op.create_index("ix_invitations_user_id", "invitations", ["user_id"])
    with op.batch_alter_table("minecraft_players") as batch:
        batch.add_column(sa.Column("shown_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("minecraft_players") as batch:
        batch.drop_column("shown_at")
    op.drop_table("invitations")
