"""Feast & Famine comes with the server's own token, and its news is kept for the Discord bot.

Revision ID: 20270117_feast_and_famine_news
Revises: 20270116_feast_and_famine
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270117_feast_and_famine_news"
down_revision: str | None = "20270116_feast_and_famine"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _server(**options: bool) -> sa.Column:
    return sa.Column(
        "server_id",
        sa.String(length=36),
        sa.ForeignKey("minecraft_servers.id", ondelete="CASCADE"),
        **options,
    )


def upgrade() -> None:
    # What servers reported stays: their sites show it until they report again.
    op.create_table(
        "feast_and_famine_reports",
        _server(primary_key=True),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("snapshot", sa.JSON(), nullable=False),
    )
    op.execute(
        "INSERT INTO feast_and_famine_reports (server_id, reported_at, snapshot) "
        "SELECT server_id, reported_at, snapshot FROM feast_and_famine_links "
        "WHERE reported_at IS NOT NULL AND snapshot IS NOT NULL"
    )
    op.drop_table("feast_and_famine_links")
    op.create_table(
        "feast_and_famine_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        _server(nullable=False),
        sa.Column("event_id", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("body", sa.JSON(), nullable=False),
        sa.UniqueConstraint("server_id", "event_id", name="uq_feast_and_famine_events_event"),
        sqlite_autoincrement=True,
    )


def downgrade() -> None:
    op.drop_table("feast_and_famine_events")
    op.drop_table("feast_and_famine_reports")
    op.create_table(
        "feast_and_famine_links",
        _server(primary_key=True),
        sa.Column("token_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("token_created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("snapshot", sa.JSON(), nullable=True),
    )
