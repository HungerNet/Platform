"""Who won each week and month.

New table ``minecraft_wins``, and on each server how far its winners have been worked out.

Revision ID: 20261229_minecraft_wins
Revises: 20261228_minecraft_periods
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261229_minecraft_wins"
down_revision: str | None = "20261228_minecraft_periods"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "minecraft_wins",
        sa.Column("server_id", sa.String(length=36), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("start", sa.Date(), nullable=False),
        sa.Column("board", sa.String(length=24), nullable=False),
        sa.Column("player_uuid", sa.String(length=36), nullable=False),
        sa.Column("value", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["player_uuid"], ["minecraft_players.uuid"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["server_id"], ["minecraft_servers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("server_id", "kind", "start", "board", "player_uuid"),
    )
    op.create_index("ix_minecraft_wins_player_uuid", "minecraft_wins", ["player_uuid"])
    op.add_column("minecraft_servers", sa.Column("settled_through", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("minecraft_servers", "settled_through")
    op.drop_table("minecraft_wins")
