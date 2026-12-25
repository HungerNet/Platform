"""Indexes for what is looked up all the time: whose session, sign-in service or permission it is,
accounts by address, and the activity log.

Revision ID: 20270105_lookup_indexes
Revises: 20270104_sign_in_protection
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270105_lookup_indexes"
down_revision: str | None = "20270104_sign_in_protection"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDEXES = (
    ("sessions", "user_id"),
    ("identities", "user_id"),
    ("user_permissions", "user_id"),
    ("admin_audit_events", "actor_user_id"),
    ("admin_audit_events", "target_id"),
    ("admin_audit_events", "created_at"),
)


def upgrade() -> None:
    for table, column in INDEXES:
        op.create_index(op.f(f"ix_{table}_{column}"), table, [column])
    # Accounts are looked up by address whatever its case.
    op.create_index("ix_users_email_lower", "users", [sa.text("lower(email)")])


def downgrade() -> None:
    op.drop_index("ix_users_email_lower", table_name="users")
    for table, column in reversed(INDEXES):
        op.drop_index(op.f(f"ix_{table}_{column}"), table_name=table)
