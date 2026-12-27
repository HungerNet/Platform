"""HungerAPI: requests for tokens that read the Minecraft server, and the tokens.

Revision ID: 20270107_hungerapi
Revises: 20270106_current_xp
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270107_hungerapi"
down_revision: str | None = "20270106_current_xp"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _time(name: str, *, nullable: bool = True) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def upgrade() -> None:
    op.create_table(
        "hungerapi_settings",
        sa.Column("id", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("api_url", sa.String(length=255), nullable=False),
        sa.Column("bridge_url", sa.String(length=255), nullable=True),
        sa.Column("intro", sa.Text(), nullable=True),
        sa.Column("scopes", sa.JSON(), nullable=False),
        sa.Column("lifetimes", sa.JSON(), nullable=False),
        sa.Column("max_tokens", sa.Integer(), nullable=False),
        sa.Column("max_pending", sa.Integer(), nullable=False),
        sa.Column("min_account_days", sa.Integer(), nullable=False),
        sa.Column("min_reason_length", sa.Integer(), nullable=False),
        sa.Column("require_verified_email", sa.Boolean(), nullable=False),
        sa.Column("require_linked_player", sa.Boolean(), nullable=False),
        sa.Column("wait_days", sa.Integer(), nullable=False),
        sa.Column("collect_days", sa.Integer(), nullable=False),
        sa.Column("expiry_notice_days", sa.Integer(), nullable=False),
        sa.Column("notify_reviewers", sa.Boolean(), nullable=False),
        _time("updated_at", nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "hungerapi_tiers",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("description", sa.String(length=300), nullable=True),
        sa.Column("level", sa.String(length=12), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        _time("created_at", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("name"),
    )
    op.create_table(
        "hungerapi_issuers",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("tier_id", sa.String(length=36), nullable=False),
        sa.Column("token_id", sa.String(length=128), nullable=False),
        sa.Column("encrypted_secret", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("policy", sa.String(length=128), nullable=True),
        sa.Column("permissions", sa.JSON(), nullable=False),
        sa.Column("burst", sa.Integer(), nullable=True),
        sa.Column("rps", sa.Integer(), nullable=True),
        sa.Column("allowed_ips", sa.JSON(), nullable=True),
        _time("expires_at"),
        _time("checked_at"),
        sa.Column("problem", sa.String(length=500), nullable=True),
        _time("created_at", nullable=False),
        sa.ForeignKeyConstraint(["tier_id"], ["hungerapi_tiers.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_id"),
    )
    op.create_index("ix_hungerapi_issuers_tier_id", "hungerapi_issuers", ["tier_id"])
    op.create_table(
        "hungerapi_requests",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("scopes", sa.JSON(), nullable=False),
        sa.Column("tier_id", sa.String(length=36), nullable=True),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(length=2000), nullable=True),
        sa.Column("status", sa.String(length=12), nullable=False),
        _time("created_at", nullable=False),
        _time("decided_at"),
        sa.Column("decided_by_id", sa.String(length=36), nullable=True),
        sa.Column("message", sa.String(length=2000), nullable=True),
        sa.Column("granted_scopes", sa.JSON(), nullable=True),
        sa.Column("granted_tier_id", sa.String(length=36), nullable=True),
        sa.Column("granted_days", sa.Integer(), nullable=True),
        _time("collect_until"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["decided_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["tier_id"], ["hungerapi_tiers.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["granted_tier_id"], ["hungerapi_tiers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_hungerapi_requests_user_id", "hungerapi_requests", ["user_id"])
    op.create_index(
        "ix_hungerapi_requests_status_created", "hungerapi_requests", ["status", "created_at"]
    )
    op.create_table(
        "hungerapi_tokens",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("request_id", sa.String(length=36), nullable=True),
        sa.Column("issuer_id", sa.String(length=36), nullable=True),
        sa.Column("token_id", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=60), nullable=False),
        sa.Column("scopes", sa.JSON(), nullable=False),
        _time("created_at", nullable=False),
        _time("rotated_at"),
        _time("expires_at"),
        _time("expiry_noticed_at"),
        _time("ended_at"),
        sa.Column("end_reason", sa.String(length=500), nullable=True),
        _time("removed_at"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["request_id"], ["hungerapi_requests.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["issuer_id"], ["hungerapi_issuers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_id"),
    )
    for column in ("user_id", "issuer_id", "ended_at"):
        op.create_index(f"ix_hungerapi_tokens_{column}", "hungerapi_tokens", [column])


def downgrade() -> None:
    for table in ("tokens", "requests", "issuers", "tiers", "settings"):
        op.drop_table(f"hungerapi_{table}")
