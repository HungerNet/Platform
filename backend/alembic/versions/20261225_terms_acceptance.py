"""Record which terms of service each account accepted, and which privacy policy it was shown.

New columns on ``users``: ``terms_version`` and ``terms_accepted_at``, and ``privacy_version``
(the privacy policy the account has been shown). All null for accounts created before this was
recorded; those accounts are asked to accept the terms.

Revision ID: 20261225_terms_acceptance
Revises: 20261224_project_transfers
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261225_terms_acceptance"
down_revision: str | None = "20261224_project_transfers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("terms_version", sa.String(length=16), nullable=True))
        batch.add_column(sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=True))
        batch.add_column(sa.Column("privacy_version", sa.String(length=16), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.drop_column("privacy_version")
        batch.drop_column("terms_accepted_at")
        batch.drop_column("terms_version")
