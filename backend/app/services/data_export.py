"""A copy of everything an account holds, as a zip: JSON files plus the images it uploaded.

``SOURCES`` lists the tables that go in, by the column that ties a row to the account;
``EXCLUDED`` lists the ones that don't, and why. A test checks that every foreign key to
``users`` is in one of the two, so a new table can't be forgotten.
"""

from __future__ import annotations

import json
import tempfile
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import IO, Any

from sqlalchemy import Table, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import Base
from app.db.models import MinecraftServer, Project, ProjectMember, User
from app.services.media_service import MediaKind, stored_file

# Never exported, whatever table they're in: hashes, secrets, delivery internals.
SECRET_COLUMNS = frozenset(
    {
        "password_hash",
        "totp_secret",
        "totp_secret_hash",
        "totp_last_step",
        "token_hash",
        "payload",
        "idempotency_key",
        "locked_until",
        "last_error",
        "meta",
        "resolved_by_id",
        "decided_by_id",
        "issuer_id",
    }
)


@dataclass(frozen=True)
class Source:
    table: str
    column: str
    file: str
    about: str


SOURCES = (
    Source("identities", "user_id", "linked_accounts", "Sign-in providers linked to the account"),
    Source("sessions", "user_id", "sessions", "Browsers that signed in"),
    Source("app_grants", "user_id", "connected_apps", "HungerNet sites you approved"),
    Source("app_refresh_tokens", "user_id", "app_sessions", "Sign-ins on those sites"),
    Source("user_roles", "user_id", "roles", "Roles you hold"),
    Source("user_permissions", "user_id", "permissions", "Extra permissions you were given"),
    Source("team_members", "user_id", "teams", "Teams you're in"),
    Source("user_badges", "user_id", "badges", "Badges you were given"),
    Source("passkeys", "user_id", "passkeys", "Passkeys you added (their public details)"),
    Source(
        "minecraft_players",
        "user_id",
        "minecraft",
        "Minecraft accounts you linked, and their statistics",
    ),
    Source("hungerapi_requests", "user_id", "hungerapi_requests", "HungerAPI tokens you asked for"),
    Source("hungerapi_tokens", "user_id", "hungerapi_tokens", "HungerAPI tokens you have or had"),
    Source("project_watches", "user_id", "watched_projects", "Projects you watch"),
    Source(
        "release_digest_items",
        "user_id",
        "release_summary",
        "Releases waiting for your next summary email",
    ),
    Source("notifications", "user_id", "notifications", "Notifications from the last months"),
    Source("user_follows", "follower_id", "following", "People you follow"),
    Source("user_follows", "followee_id", "followers", "People who follow you"),
    Source("project_stars", "user_id", "starred_projects", "Projects you starred"),
    Source("project_pins", "user_id", "pinned_projects", "Projects pinned to your profile"),
    Source("project_releases", "author_id", "releases", "Releases you published"),
    Source("project_transfers", "from_user_id", "transfers_offered", "Projects you offered"),
    Source("project_transfers", "to_user_id", "transfers_received", "Projects offered to you"),
    Source("invitations", "user_id", "invitations", "Teams and projects you're invited to"),
    Source("invitations", "invited_by_id", "invitations_sent", "People you invited"),
    Source("project_reports", "reporter_id", "project_reports", "Projects you reported"),
    Source("user_reports", "reporter_id", "profile_reports", "Profiles you reported"),
    Source("admin_audit_events", "actor_user_id", "activity_log", "Security and admin actions"),
    Source("email_messages", "user_id", "emails", "Emails we sent you recently"),
)

EXCLUDED = {
    ("project_members", "user_id"): "exported with the projects themselves (projects.json)",
    ("account_tokens", "user_id"): "short-lived emailed links and codes, stored as hashes",
    ("recovery_codes", "user_id"): "stored as hashes",
    ("oauth_transactions", "user_id"): "minutes-long provider sign-in state",
    ("user_reports", "user_id"): "written by other people, who were promised confidentiality",
    ("user_reports", "resolved_by_id"): "staff work, in the activity log",
    ("project_reports", "resolved_by_id"): "staff work, in the activity log",
    ("email_suppressions", "created_by"): "staff work, in the activity log",
    ("hungerapi_requests", "decided_by_id"): "staff work, in the activity log",
    ("backup_runs", "created_by"): "staff work, in the activity log",
}

# Ids that point at these get the readable columns added next to them.
_LABELS = {
    "projects": ("slug", "title"),
    "teams": ("slug", "name"),
    "roles": ("key", "name"),
    "badges": ("key", "label"),
    "users": ("username", "display_name"),
}


def _json_default(value: Any) -> str:
    if isinstance(value, datetime):
        return (value.replace(tzinfo=UTC) if value.tzinfo is None else value).isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _dump(value: Any) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False, default=_json_default)


async def _labels(
    db: AsyncSession, table: Table, rows: list[dict[str, Any]], own_column: str
) -> None:
    """Add the slug/name of what each row points at next to its raw id."""
    for column in table.columns:
        reference = next(iter(column.foreign_keys), None)
        if reference is None or column.name == own_column or column.name in SECRET_COLUMNS:
            continue
        target = reference.column.table
        if target.name not in _LABELS:
            continue
        names = _LABELS[target.name]
        ids = {row[column.name] for row in rows if row.get(column.name)}
        if not ids:
            continue
        found = {
            item.id: {name: getattr(item, name) for name in names}
            for item in await db.execute(
                select(target.c.id, *(target.c[name] for name in names)).where(target.c.id.in_(ids))
            )
        }
        for row in rows:
            if row.get(column.name) in found:
                row[column.name.removesuffix("_id")] = found[row[column.name]]


async def _rows(db: AsyncSession, source: Source, user_id: str) -> list[dict[str, Any]]:
    table = Base.metadata.tables[source.table]
    columns = [column for column in table.columns if column.name not in SECRET_COLUMNS]
    result = await db.execute(select(*columns).where(table.c[source.column] == user_id))
    rows = [dict(row) for row in result.mappings()]
    await _labels(db, table, rows, source.column)
    for row in rows:
        row.pop(source.column, None)
    return rows


async def _projects(
    db: AsyncSession, user_id: str
) -> tuple[list[dict[str, Any]], list[str | None]]:
    """Projects the account is on, in full for the ones it owns, and their image URLs."""
    memberships = (
        await db.execute(
            select(Project, ProjectMember.role, ProjectMember.created_at)
            .join(ProjectMember, ProjectMember.project_id == Project.id)
            .where(ProjectMember.user_id == user_id)
            .order_by(Project.created_at)
        )
    ).all()
    projects: list[dict[str, Any]] = []
    images: list[str | None] = []
    for project, role, joined_at in memberships:
        entry: dict[str, Any] = {
            "id": project.id,
            "slug": project.slug,
            "title": project.title,
            "your_role": role,
            "member_since": joined_at,
        }
        if role == "owner":
            entry |= {
                column.name: getattr(project, column.name) for column in Project.__table__.columns
            }
            entry["tags"] = [tag.name for tag in project.tags]
            entry["images"] = [
                {"url": image.url, "caption": image.caption} for image in project.images
            ]
            images += [project.icon_url, project.banner_url]
            images += [image.url for image in project.images]
        projects.append(entry)
    return projects, images


async def _add_statistics(db: AsyncSession, players: list[dict[str, Any]]) -> None:
    """What each linked player did on each server. Those tables know players, not accounts."""
    for name, key in (
        ("minecraft_stats", "statistics"),
        ("minecraft_days", "statistics_by_day"),
        ("minecraft_milestones", "milestones"),
        ("minecraft_wins", "wins"),
    ):
        table = Base.metadata.tables[name]
        result = await db.execute(
            select(MinecraftServer.name.label("server"), *table.columns)
            .join(MinecraftServer, MinecraftServer.id == table.c.server_id)
            .where(table.c.player_uuid.in_([player["uuid"] for player in players]))
            .order_by(MinecraftServer.name, *table.primary_key.columns)
        )
        rows = [dict(row) for row in result.mappings()]
        for player in players:
            player[key] = [
                {k: v for k, v in row.items() if k not in ("server_id", "player_uuid")}
                for row in rows
                if row["player_uuid"] == player["uuid"]
            ]


async def collect(db: AsyncSession, user: User) -> tuple[dict[str, Any], list[Path]]:
    """Every JSON document of the export by file name, and the image files to include."""
    account = {
        column.name: getattr(user, column.name)
        for column in User.__table__.columns
        if column.name not in SECRET_COLUMNS
    }
    account["has_password"] = bool(user.password_hash)
    documents: dict[str, Any] = {"account": account}
    documents["projects"], project_images = await _projects(db, user.id)
    for source in SOURCES:
        documents[source.file] = await _rows(db, source, user.id)
    await _add_statistics(db, documents["minecraft"])
    wanted: list[tuple[str | None, MediaKind]] = [
        (user.avatar_url, "avatars"),
        (user.profile_background_url, "backgrounds"),
        *((url, "projects") for url in project_images),
    ]
    files = {path for url, kind in wanted if (path := stored_file(url, kind)) is not None}
    return documents, sorted(files)


def _readme(user: User, documents: dict[str, Any]) -> str:
    about = {"account": "Your profile and settings", "projects": "Projects you own or maintain"}
    about |= {source.file: source.about for source in SOURCES}
    lines = [
        f"HungerNet data for @{user.username}",
        f"Created {datetime.now(UTC):%d %B %Y, %H:%M} UTC",
        "",
        "Times are in UTC. Images you uploaded are in media/.",
        "",
        *(
            f"{name}.json: {about[name]}" + (f" ({len(rows)})" if isinstance(rows, list) else "")
            for name, rows in documents.items()
        ),
        "",
        "Left out: password and two-factor secrets (stored so nobody can read them, or only to",
        "check your codes), and reports other people made about you or your projects.",
        "",
    ]
    return "\n".join(lines)


def build_archive(user: User, documents: dict[str, Any], files: list[Path]) -> IO[bytes]:
    """The zip, in memory up to 16 MB and on disk beyond that. The caller closes it."""
    archive: IO[bytes] = tempfile.SpooledTemporaryFile(max_size=16 * 1024 * 1024)  # noqa: SIM115
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as target:
        target.writestr("README.txt", _readme(user, documents))
        for name, document in documents.items():
            target.writestr(f"{name}.json", _dump(document))
        for path in files:
            if path.is_file():
                # Images are compressed already.
                target.write(path, f"media/{path.parent.name}/{path.name}", zipfile.ZIP_STORED)
    archive.seek(0)
    return archive


def stream(archive: IO[bytes], chunk_size: int = 64 * 1024) -> Iterator[bytes]:
    try:
        while chunk := archive.read(chunk_size):
            yield chunk
    finally:
        archive.close()
