"""The level players have right now is ranked too.

It stays empty until the server's mod sends it.

Revision ID: 20270106_current_xp
Revises: 20270105_lookup_indexes
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270106_current_xp"
down_revision: str | None = "20270105_lookup_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEX = "ix_minecraft_stats_xp_centilevels"


def upgrade() -> None:
    op.add_column("minecraft_stats", sa.Column("xp_centilevels", sa.BigInteger(), nullable=True))
    op.create_index(INDEX, "minecraft_stats", ["server_id", "xp_centilevels"])


def downgrade() -> None:
    op.drop_index(INDEX, "minecraft_stats")
    with op.batch_alter_table("minecraft_stats") as batch:
        batch.drop_column("xp_centilevels")
