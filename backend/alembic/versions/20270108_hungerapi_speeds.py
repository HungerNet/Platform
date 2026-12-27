"""HungerAPI: speeds and usage of each token, issuers for all tiers, and players who hid themselves.

Revision ID: 20270108_hungerapi_speeds
Revises: 20270107_hungerapi
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270108_hungerapi_speeds"
down_revision: str | None = "20270107_hungerapi"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NUMBERS = {
    "hungerapi_tiers": ("burst", "rps"),
    "hungerapi_issuers": ("token_max", "token_burst", "token_rps"),
    "hungerapi_tokens": ("burst", "rps"),
}
TIER_KEY = "fk_hungerapi_tokens_tier_id"


def upgrade() -> None:
    for table, columns in NUMBERS.items():
        for column in columns:
            op.add_column(table, sa.Column(column, sa.Integer(), nullable=True))
    op.add_column(
        "hungerapi_settings",
        sa.Column("demo", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.alter_column("hungerapi_settings", "demo", server_default=None)
    op.alter_column("hungerapi_issuers", "tier_id", nullable=True)

    op.add_column("hungerapi_tokens", sa.Column("tier_id", sa.String(length=36), nullable=True))
    op.create_foreign_key(
        TIER_KEY, "hungerapi_tokens", "hungerapi_tiers", ["tier_id"], ["id"], ondelete="SET NULL"
    )
    # Until now, a token's tier was that of its issuer.
    op.execute(
        "UPDATE hungerapi_tokens SET tier_id = (SELECT tier_id FROM hungerapi_issuers "
        "WHERE hungerapi_issuers.id = hungerapi_tokens.issuer_id)"
    )
    for column in ("usage_at", "last_used_at"):
        op.add_column(
            "hungerapi_tokens", sa.Column(column, sa.DateTime(timezone=True), nullable=True)
        )
    for column in ("requests", "limited"):
        op.add_column(
            "hungerapi_tokens",
            sa.Column(column, sa.BigInteger(), nullable=False, server_default="0"),
        )
        op.alter_column("hungerapi_tokens", column, server_default=None)
    op.add_column(
        "minecraft_players",
        sa.Column("hidden_in_api", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.alter_column("minecraft_players", "hidden_in_api", server_default=None)


def downgrade() -> None:
    op.drop_column("minecraft_players", "hidden_in_api")
    for column in ("limited", "requests", "last_used_at", "usage_at"):
        op.drop_column("hungerapi_tokens", column)
    op.drop_constraint(TIER_KEY, "hungerapi_tokens", type_="foreignkey")
    op.drop_column("hungerapi_tokens", "tier_id")
    # An issuer for all tiers has to be in one again: the first.
    op.execute(
        "UPDATE hungerapi_issuers SET tier_id = "
        "(SELECT id FROM hungerapi_tiers ORDER BY position LIMIT 1) WHERE tier_id IS NULL"
    )
    op.alter_column("hungerapi_issuers", "tier_id", nullable=False)
    op.drop_column("hungerapi_settings", "demo")
    for table, columns in NUMBERS.items():
        for column in columns:
            op.drop_column(table, column)
