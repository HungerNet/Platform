"""Release notifications and imports, passkeys, and Minecraft servers with their players.

New tables: ``project_watches`` and ``notifications``; ``passkeys``; ``minecraft_servers``
(with Hunger SMP in it), ``minecraft_samples``, ``minecraft_players``, ``minecraft_stats`` and
``minecraft_link_codes``.

New columns: where a project's releases are imported from and how that went (``projects``), and
which release at the source an imported one is (``project_releases``).

Revision ID: 20261227_minecraft_passkeys
Revises: 20261226_email_and_operations
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa

from alembic import op

revision: str = "20261227_minecraft_passkeys"
down_revision: str | None = "20261226_email_and_operations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

RANKED = ("play_seconds", "deaths", "player_kills", "mob_kills", "distance_cm", "blocks_mined")


def _time(name: str, *, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def upgrade() -> None:
    op.create_table(
        "project_watches",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        _time("created_at"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "project_id"),
    )
    op.create_index("ix_project_watches_project_id", "project_watches", ["project_id"])
    op.create_table(
        "notifications",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("kind", sa.String(length=24), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body", sa.String(length=500), nullable=True),
        sa.Column("url", sa.String(length=500), nullable=True),
        sa.Column("image_url", sa.String(length=500), nullable=True),
        sa.Column("project_id", sa.String(length=36), nullable=True),
        _time("created_at"),
        _time("read_at", nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_notifications_project_id", "notifications", ["project_id"])
    op.create_index(
        "ix_notifications_user_id_created_at", "notifications", ["user_id", "created_at"]
    )

    op.create_table(
        "passkeys",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("credential_id", sa.String(length=1400), nullable=False),
        sa.Column("public_key", sa.Text(), nullable=False),
        sa.Column("rp_id", sa.String(length=253), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("sign_count", sa.BigInteger(), nullable=False),
        sa.Column("transports", sa.JSON(), nullable=False),
        sa.Column("backed_up", sa.Boolean(), nullable=False),
        _time("created_at"),
        _time("last_used_at", nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("credential_id"),
    )
    op.create_index("ix_passkeys_user_id", "passkeys", ["user_id"])

    servers = op.create_table(
        "minecraft_servers",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("key", sa.String(length=48), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("address", sa.String(length=255), nullable=True),
        sa.Column("website_url", sa.String(length=500), nullable=True),
        sa.Column("monitored", sa.Boolean(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=True),
        _time("token_created_at", nullable=True),
        _time("reported_at", nullable=True),
        sa.Column("reported_players", sa.Integer(), nullable=True),
        sa.Column("reported_max_players", sa.Integer(), nullable=True),
        sa.Column("platform", sa.String(length=32), nullable=True),
        sa.Column("minecraft_version", sa.String(length=32), nullable=True),
        sa.Column("mod_version", sa.String(length=32), nullable=True),
        _time("created_at"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("key"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_table(
        "minecraft_samples",
        sa.Column("server_id", sa.String(length=36), nullable=False),
        sa.Column("minute", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("online", sa.Boolean(), nullable=False),
        sa.Column("players", sa.Integer(), nullable=False),
        sa.Column("max_players", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["server_id"], ["minecraft_servers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("server_id", "minute"),
    )
    op.create_table(
        "minecraft_players",
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=32), nullable=False),
        sa.Column("name_lower", sa.String(length=32), nullable=False),
        sa.Column("edition", sa.String(length=8), nullable=False),
        sa.Column("hidden", sa.Boolean(), nullable=False),
        sa.Column("skin", sa.String(length=80), nullable=True),
        _time("skin_checked_at", nullable=True),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        _time("linked_at", nullable=True),
        sa.Column("show_on_profile", sa.Boolean(), nullable=False),
        _time("created_at"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("uuid"),
    )
    op.create_index("ix_minecraft_players_name_lower", "minecraft_players", ["name_lower"])
    op.create_index("ix_minecraft_players_user_id", "minecraft_players", ["user_id"])
    op.create_table(
        "minecraft_stats",
        sa.Column("server_id", sa.String(length=36), nullable=False),
        sa.Column("player_uuid", sa.String(length=36), nullable=False),
        _time("first_seen"),
        _time("last_seen"),
        *(sa.Column(name, sa.BigInteger(), nullable=False) for name in RANKED),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["player_uuid"], ["minecraft_players.uuid"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["server_id"], ["minecraft_servers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("server_id", "player_uuid"),
    )
    op.create_index("ix_minecraft_stats_player_uuid", "minecraft_stats", ["player_uuid"])
    for name in RANKED:
        op.create_index(f"ix_minecraft_stats_{name}", "minecraft_stats", ["server_id", name])
    op.create_table(
        "minecraft_link_codes",
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("player_uuid", sa.String(length=36), nullable=False),
        sa.Column("server_id", sa.String(length=36), nullable=False),
        _time("expires_at"),
        sa.ForeignKeyConstraint(["player_uuid"], ["minecraft_players.uuid"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["server_id"], ["minecraft_servers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("code_hash"),
        sa.UniqueConstraint("player_uuid"),
    )
    op.bulk_insert(
        servers,
        [
            {
                "id": str(uuid4()),
                "key": "hungersmp",
                "name": "Hunger SMP",
                "address": "mc.hungersmp.com",
                "website_url": "https://hungersmp.com",
                "monitored": True,
                "created_at": datetime.now(UTC),
            }
        ],
    )

    with op.batch_alter_table("projects") as batch:
        batch.add_column(sa.Column("release_source", sa.String(length=16), nullable=True))
        batch.add_column(_time("releases_checked_at", nullable=True))
        batch.add_column(sa.Column("releases_imported_from", sa.String(length=200), nullable=True))
        batch.add_column(sa.Column("release_import_error", sa.String(length=300), nullable=True))
        batch.add_column(
            sa.Column("releases_ignored", sa.JSON(), nullable=False, server_default="[]")
        )
        batch.create_index("ix_projects_release_source", ["release_source"])
    with op.batch_alter_table("project_releases") as batch:
        batch.add_column(sa.Column("external_id", sa.String(length=80), nullable=True))
        batch.add_column(
            sa.Column("edited", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch.create_unique_constraint(
            "uq_project_releases_external_id", ["project_id", "external_id"]
        )


def downgrade() -> None:
    with op.batch_alter_table("project_releases") as batch:
        batch.drop_constraint("uq_project_releases_external_id", type_="unique")
        batch.drop_column("edited")
        batch.drop_column("external_id")
    with op.batch_alter_table("projects") as batch:
        batch.drop_index("ix_projects_release_source")
        for name in (
            "releases_ignored",
            "release_import_error",
            "releases_imported_from",
            "releases_checked_at",
            "release_source",
        ):
            batch.drop_column(name)
    # Indexes go with their tables.
    for table in (
        "minecraft_link_codes",
        "minecraft_stats",
        "minecraft_players",
        "minecraft_samples",
        "minecraft_servers",
        "passkeys",
        "notifications",
        "project_watches",
    ):
        op.drop_table(table)
