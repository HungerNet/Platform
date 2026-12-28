"""The order of the directory, arranged by moderators.

Revision ID: 20270114_directory_order
Revises: 20270113_compatibility
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20270114_directory_order"
down_revision: str | None = "20270113_compatibility"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("directory_position", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "directory_position")
