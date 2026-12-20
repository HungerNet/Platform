"""Default icons for the seeded projects that have a brand logo.

Sets ``icon_url`` for HungerNet, OptiFine for Fabric, The Hunger SMP and Vigil, but only
where no icon has been uploaded yet. The value is a path on hungernet.dev
(``/project-icons/<slug>.png``, served by the hub app and kept in step with ``brand/`` by
``pnpm brand:sync``); the frontend resolves it against the hub's origin. Owners can replace
or remove the icon from the project editor as usual. The downgrade clears only icons that
still have these default values.

Revision ID: 20261220_project_icons
Revises: 20261219_project_directory
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261220_project_icons"
down_revision: str | None = "20261219_project_directory"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ICONS: dict[str, str] = {
    slug: f"/project-icons/{slug}.png"
    for slug in ("hungernet", "optifine-for-fabric", "the-hunger-smp", "vigil")
}


def upgrade() -> None:
    bind = op.get_bind()
    for slug, url in ICONS.items():
        bind.execute(
            sa.text("UPDATE projects SET icon_url = :url WHERE slug = :slug AND icon_url IS NULL"),
            {"url": url, "slug": slug},
        )


def downgrade() -> None:
    bind = op.get_bind()
    for slug, url in ICONS.items():
        bind.execute(
            sa.text("UPDATE projects SET icon_url = NULL WHERE slug = :slug AND icon_url = :url"),
            {"url": url, "slug": slug},
        )
