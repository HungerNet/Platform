"""Weekly and monthly leaderboards, milestones, and the Discord bot's token.

New tables: ``minecraft_days`` (what each player added per day) and ``minecraft_milestones``.
Days can't be worked out afterwards, so weeks and months start counting with this release.

Revision ID: 20261228_minecraft_periods
Revises: 20261227_minecraft_passkeys
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261228_minecraft_periods"
down_revision: str | None = "20261227_minecraft_passkeys"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

RANKED = ("play_seconds", "deaths", "player_kills", "mob_kills", "distance_cm", "blocks_mined")


def _owners() -> list[sa.ForeignKeyConstraint]:
    return [
        sa.ForeignKeyConstraint(["player_uuid"], ["minecraft_players.uuid"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["server_id"], ["minecraft_servers.id"], ondelete="CASCADE"),
    ]


def upgrade() -> None:
    op.create_table(
        "minecraft_days",
        sa.Column("server_id", sa.String(length=36), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("player_uuid", sa.String(length=36), nullable=False),
        *(sa.Column(name, sa.BigInteger(), nullable=False) for name in RANKED),
        *_owners(),
        sa.PrimaryKeyConstraint("server_id", "day", "player_uuid"),
    )
    op.create_index("ix_minecraft_days_player_uuid", "minecraft_days", ["player_uuid"])
    op.create_table(
        "minecraft_milestones",
        sa.Column("server_id", sa.String(length=36), nullable=False),
        sa.Column("player_uuid", sa.String(length=36), nullable=False),
        sa.Column("board", sa.String(length=24), nullable=False),
        sa.Column("value", sa.BigInteger(), autoincrement=False, nullable=False),
        sa.Column("reached_at", sa.DateTime(timezone=True), nullable=True),
        *_owners(),
        sa.PrimaryKeyConstraint("server_id", "player_uuid", "board", "value"),
    )
    op.create_index("ix_minecraft_milestones_player_uuid", "minecraft_milestones", ["player_uuid"])
    op.create_index(
        "ix_minecraft_milestones_reached_at", "minecraft_milestones", ["server_id", "reached_at"]
    )
    with op.batch_alter_table("minecraft_servers") as batch:
        batch.add_column(sa.Column("bot_token_hash", sa.String(length=64), nullable=True))
        for name in ("bot_token_created_at", "bot_seen_at"):
            batch.add_column(sa.Column(name, sa.DateTime(timezone=True), nullable=True))
        batch.create_unique_constraint("uq_minecraft_servers_bot_token_hash", ["bot_token_hash"])


def downgrade() -> None:
    with op.batch_alter_table("minecraft_servers") as batch:
        batch.drop_constraint("uq_minecraft_servers_bot_token_hash", type_="unique")
        for name in ("bot_seen_at", "bot_token_created_at", "bot_token_hash"):
            batch.drop_column(name)
    op.drop_table("minecraft_milestones")
    op.drop_table("minecraft_days")
