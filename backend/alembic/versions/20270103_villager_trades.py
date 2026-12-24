"""Villager trades are ranked too.

The total stays empty until the server's mod sends it.

Revision ID: 20270103_villager_trades
Revises: 20270102_invitations
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270103_villager_trades"
down_revision: str | None = "20270102_invitations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEX = "ix_minecraft_stats_villager_trades"


def upgrade() -> None:
    op.add_column("minecraft_stats", sa.Column("villager_trades", sa.BigInteger(), nullable=True))
    op.create_index(INDEX, "minecraft_stats", ["server_id", "villager_trades"])
    op.add_column(
        "minecraft_days",
        sa.Column("villager_trades", sa.BigInteger(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    with op.batch_alter_table("minecraft_days") as batch:
        batch.drop_column("villager_trades")
    op.drop_index(INDEX, "minecraft_stats")
    with op.batch_alter_table("minecraft_stats") as batch:
        batch.drop_column("villager_trades")
