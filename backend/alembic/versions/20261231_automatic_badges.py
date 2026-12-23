"""The automatic badges can be changed, and a badge can go without a colour of its own.

Revision ID: 20261231_automatic_badges
Revises: 20261230_badges
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261231_automatic_badges"
down_revision: str | None = "20261230_badges"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("badges") as batch:
        batch.alter_column("color", existing_type=sa.String(length=7), nullable=True)


def downgrade() -> None:
    # Before, these had no row, and every other badge had a colour.
    op.execute("DELETE FROM badges WHERE key IN ('staff', 'official_creator', 'early_member')")
    op.execute("UPDATE badges SET color = '#71717a' WHERE color IS NULL")
    with op.batch_alter_table("badges") as batch:
        batch.alter_column("color", existing_type=sa.String(length=7), nullable=False)
