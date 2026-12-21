"""Profiles: links, About section, accent colour, privacy switches, follows, reports.

New ``users`` columns: ``profile_links``, ``profile_readme``, ``accent_color``,
``show_starred``, ``show_teams``, ``show_presence`` (the switches default to on, so existing
profiles look the same). New tables: ``user_follows``, ``user_reports``.

Revision ID: 20261223_profiles
Revises: 20261222_project_community
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261223_profiles"
down_revision: str | None = "20261222_project_community"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("profile_links", sa.JSON(), nullable=False, server_default="[]"))
        batch.add_column(sa.Column("profile_readme", sa.Text(), nullable=True))
        batch.add_column(sa.Column("accent_color", sa.String(7), nullable=True))
        for column in ("show_starred", "show_teams", "show_presence"):
            batch.add_column(
                sa.Column(column, sa.Boolean(), nullable=False, server_default=sa.true())
            )

    op.create_table(
        "user_follows",
        sa.Column(
            "follower_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "followee_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_user_follows_followee_id", "user_follows", ["followee_id"])

    op.create_table(
        "user_reports",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "reporter_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reason", sa.String(24), nullable=False),
        sa.Column("details", sa.String(2000), nullable=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("resolution_note", sa.String(1000), nullable=True),
        sa.Column(
            "resolved_by_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_user_reports_user_id", "user_reports", ["user_id"])
    op.create_index("ix_user_reports_reporter_id", "user_reports", ["reporter_id"])
    op.create_index("ix_user_reports_status", "user_reports", ["status"])


def downgrade() -> None:
    op.drop_table("user_reports")
    op.drop_table("user_follows")
    with op.batch_alter_table("users") as batch:
        for column in (
            "show_presence",
            "show_teams",
            "show_starred",
            "accent_color",
            "profile_readme",
            "profile_links",
        ):
            batch.drop_column(column)
