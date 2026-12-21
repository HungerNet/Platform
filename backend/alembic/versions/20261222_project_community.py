"""Teams, gallery, releases, stars, pins, reports, takedowns, listing notes and live stats.

New tables: ``teams``, ``team_members``, ``project_images``, ``project_releases``,
``project_stars``, ``project_pins``, ``project_reports``.

New ``projects`` columns: ``team_id``, ``star_count``, ``listing_note``, ``taken_down_at``,
``takedown_reason``, ``stats``, ``stats_fetched_at``. No existing data changes.

Revision ID: 20261222_project_community
Revises: 20261221_personal_projects
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261222_project_community"
down_revision: str | None = "20261221_personal_projects"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _ts(name: str, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def upgrade() -> None:
    op.create_table(
        "teams",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("slug", sa.String(48), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("description", sa.String(500), nullable=True),
        _ts("created_at"),
    )
    op.create_index("ix_teams_slug", "teams", ["slug"], unique=True)
    op.create_table(
        "team_members",
        sa.Column(
            "team_id",
            sa.String(36),
            sa.ForeignKey("teams.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("role", sa.String(16), nullable=False),
        _ts("created_at"),
    )
    op.create_index("ix_team_members_user_id", "team_members", ["user_id"])

    with op.batch_alter_table("projects") as batch:
        batch.add_column(sa.Column("team_id", sa.String(36), nullable=True))
        batch.add_column(sa.Column("star_count", sa.Integer(), nullable=False, server_default="0"))
        batch.add_column(sa.Column("listing_note", sa.String(1000), nullable=True))
        batch.add_column(_ts("taken_down_at", nullable=True))
        batch.add_column(sa.Column("takedown_reason", sa.String(1000), nullable=True))
        batch.add_column(sa.Column("stats", sa.JSON(), nullable=True))
        batch.add_column(_ts("stats_fetched_at", nullable=True))
        batch.create_index("ix_projects_team_id", ["team_id"])
        batch.create_foreign_key(
            "fk_projects_team_id_teams", "teams", ["team_id"], ["id"], ondelete="SET NULL"
        )

    project_fk = sa.ForeignKey("projects.id", ondelete="CASCADE")
    op.create_table(
        "project_images",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("project_id", sa.String(36), project_fk, nullable=False),
        sa.Column("url", sa.String(500), nullable=False),
        sa.Column("caption", sa.String(200), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
        _ts("created_at"),
    )
    op.create_index("ix_project_images_project_id", "project_images", ["project_id"])

    op.create_table(
        "project_releases",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "project_id",
            sa.String(36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version", sa.String(64), nullable=False),
        sa.Column("title", sa.String(160), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("channel", sa.String(16), nullable=False),
        sa.Column("download_url", sa.String(500), nullable=True),
        sa.Column(
            "author_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        _ts("published_at"),
        _ts("created_at"),
        _ts("updated_at"),
    )
    op.create_index("ix_project_releases_project_id", "project_releases", ["project_id"])
    op.create_index("ix_project_releases_published_at", "project_releases", ["published_at"])

    op.create_table(
        "project_stars",
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "project_id",
            sa.String(36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        _ts("created_at"),
    )
    op.create_index("ix_project_stars_project_id", "project_stars", ["project_id"])

    op.create_table(
        "project_pins",
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "project_id",
            sa.String(36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("position", sa.Integer(), nullable=False),
    )
    op.create_index("ix_project_pins_project_id", "project_pins", ["project_id"])

    op.create_table(
        "project_reports",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "project_id",
            sa.String(36),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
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
        _ts("created_at"),
        _ts("resolved_at", nullable=True),
    )
    op.create_index("ix_project_reports_project_id", "project_reports", ["project_id"])
    op.create_index("ix_project_reports_reporter_id", "project_reports", ["reporter_id"])
    op.create_index("ix_project_reports_status", "project_reports", ["status"])


def downgrade() -> None:
    for table in (
        "project_reports",
        "project_pins",
        "project_stars",
        "project_releases",
        "project_images",
    ):
        op.drop_table(table)
    with op.batch_alter_table("projects") as batch:
        batch.drop_constraint("fk_projects_team_id_teams", type_="foreignkey")
        batch.drop_index("ix_projects_team_id")
        for column in (
            "stats_fetched_at",
            "stats",
            "takedown_reason",
            "taken_down_at",
            "listing_note",
            "star_count",
            "team_id",
        ):
            batch.drop_column(column)
    op.drop_table("team_members")
    op.drop_table("teams")
