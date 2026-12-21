"""Personal projects: anyone can publish to their profile; the directory is reviewed.

* ``projects`` gains ``listing``: ``personal`` | ``requested`` | ``official``.
* The ``pending`` state is retired. Publishing is now always the owner's call; what needs
  review is a place in the official directory (``listing``).
* Permission nodes are renamed to match: ``projects.create`` -> ``projects.submit`` (ask for
  an official listing) and ``projects.publish`` -> ``projects.official`` (list officially
  without review). Role grants and direct user grants move with them.

Data migration:

* ``published``, ``unlisted`` and ``archived`` projects were in (or had been through) the
  directory: they become ``official``.
* ``pending`` projects become ``published`` + ``requested``: they now show on their owner's
  profile and stay in the moderators' review queue.
* ``draft`` projects never went through review: they become ``personal``.

The downgrade reverses this (``requested`` projects return to ``pending``; projects that are
published or unlisted and ``personal`` become drafts, because the old model had no
unreviewed public state).

Revision ID: 20261221_personal_projects
Revises: 20261220_project_icons
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261221_personal_projects"
down_revision: str | None = "20261220_project_icons"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

RENAMES = {
    "projects.create": (
        "projects.submit",
        "Submit your projects to the official HungerNet directory (a moderator reviews them)",
    ),
    "projects.publish": (
        "projects.official",
        "Add your projects to the official HungerNet directory without review",
    ),
}
OLD_DESCRIPTIONS = {
    "projects.create": "Create and edit your own projects on HungerNet (drafts need review)",
    "projects.publish": "Publish your own projects without review",
}


def _rename_permission(old: str, new: str, description: str) -> None:
    bind = op.get_bind()
    old_id = bind.execute(
        sa.text("SELECT id FROM permissions WHERE key = :key"), {"key": old}
    ).scalar()
    new_id = bind.execute(
        sa.text("SELECT id FROM permissions WHERE key = :key"), {"key": new}
    ).scalar()
    if old_id and not new_id:
        bind.execute(
            sa.text("UPDATE permissions SET key = :new, description = :description WHERE id = :id"),
            {"new": new, "description": description, "id": old_id},
        )
    elif old_id and new_id:
        # Both rows exist (the app registered the new node first): merge the grants.
        roles = bind.execute(
            sa.text(
                "SELECT role_id FROM role_permissions WHERE permission_id = :old "
                "AND role_id NOT IN (SELECT role_id FROM role_permissions WHERE permission_id = :new)"
            ),
            {"old": old_id, "new": new_id},
        ).scalars()
        for role_id in list(roles):
            bind.execute(
                sa.text("INSERT INTO role_permissions (role_id, permission_id) VALUES (:r, :p)"),
                {"r": role_id, "p": new_id},
            )
        bind.execute(
            sa.text("DELETE FROM role_permissions WHERE permission_id = :old"), {"old": old_id}
        )
        bind.execute(sa.text("DELETE FROM permissions WHERE id = :old"), {"old": old_id})
    # Neither row: nothing to move; the app registers the node on startup.
    bind.execute(
        sa.text("UPDATE user_permissions SET permission = :new WHERE permission = :old"),
        {"new": new, "old": old},
    )


def upgrade() -> None:
    with op.batch_alter_table("projects") as batch:
        batch.add_column(
            sa.Column("listing", sa.String(16), nullable=False, server_default="personal")
        )
        batch.create_index("ix_projects_listing", ["listing"])

    op.execute(
        "UPDATE projects SET listing = 'official' "
        "WHERE state IN ('published', 'unlisted', 'archived')"
    )
    op.execute(
        "UPDATE projects SET listing = 'requested', state = 'published' WHERE state = 'pending'"
    )
    op.execute(
        "UPDATE projects SET published_at = updated_at "
        "WHERE state = 'published' AND published_at IS NULL"
    )

    for old, (new, description) in RENAMES.items():
        _rename_permission(old, new, description)


def downgrade() -> None:
    for old, (new, _) in RENAMES.items():
        _rename_permission(new, old, OLD_DESCRIPTIONS[old])

    op.execute("UPDATE projects SET state = 'pending' WHERE listing = 'requested'")
    op.execute(
        "UPDATE projects SET state = 'draft' "
        "WHERE listing = 'personal' AND state IN ('published', 'unlisted')"
    )
    with op.batch_alter_table("projects") as batch:
        batch.drop_index("ix_projects_listing")
        batch.drop_column("listing")
