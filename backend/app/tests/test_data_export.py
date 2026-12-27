"""The data export holds everything about an account, and nothing secret or someone else's."""

from __future__ import annotations

import io
import json
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.core.security import encrypt_totp_secret, hash_password, hash_totp_secret, new_totp_secret
from app.db.base import Base
from app.db.models import (
    AuditEvent,
    EmailMessage,
    Identity,
    Project,
    ProjectMember,
    ProjectStar,
    Team,
    TeamMember,
    User,
    UserFollow,
    UserReport,
)
from app.services import mfa_service
from app.services.data_export import EXCLUDED, SECRET_COLUMNS, SOURCES
from app.tests.helpers import make_user, sign_in

EXPORT = "/api/v1/users/me/export"


def test_every_table_about_accounts_is_exported_or_deliberately_not() -> None:
    """Fails for a new column that points at an account: add it to SOURCES or EXCLUDED."""
    exported = {(source.table, source.column) for source in SOURCES}
    pointing_at_users = {
        (table.name, column.name)
        for table in Base.metadata.sorted_tables
        for column in table.columns
        for key in column.foreign_keys
        if key.column.table.name == "users"
    }
    assert exported | set(EXCLUDED) == pointing_at_users
    assert not exported & set(EXCLUDED)


def test_every_secret_column_is_left_out() -> None:
    """Fails for a new column that sounds secret: add it to SECRET_COLUMNS if it is."""
    suspicious = ("hash", "secret", "token", "encrypted", "password", "payload")
    harmless = {"token_id"}  # HungerBridge's name for a token, which it's no secret of
    for table in {source.table for source in SOURCES} | {"users"}:
        for column in Base.metadata.tables[table].columns:
            if any(word in column.name for word in suspicious) and column.name not in harmless:
                assert column.name in SECRET_COLUMNS, f"{table}.{column.name}"


async def _account(db, tmp_path: Path) -> tuple[User, list[str]]:
    """Someone with a bit of everything, and strings the export must not contain."""
    user = await make_user(db, "alex")
    other = await make_user(db, "sam")
    secret = new_totp_secret()
    user.password_hash = hash_password("cobalt river lantern! 82")
    user.totp_secret = encrypt_totp_secret(secret)
    user.totp_secret_hash = hash_totp_secret(secret)
    codes = await mfa_service.generate_recovery_codes(db, user)

    name = f"{'a' * 32}.png"
    (tmp_path / "avatars").mkdir()
    (tmp_path / "avatars" / name).write_bytes(b"\x89PNG\r\n\x1a\nimage")
    user.avatar_url = f"{settings.avatar_public_base_url}/media/avatars/{name}"

    mine = Project(slug="lumen", title="Lumen", description="Mine")
    theirs = Project(slug="other", title="Other", description="Private notes of the owner")
    team = Team(slug="night-shift", name="Night Shift")
    db.add_all([mine, theirs, team])
    await db.flush()
    db.add_all(
        [
            ProjectMember(project_id=mine.id, user_id=user.id, role="owner"),
            ProjectMember(project_id=theirs.id, user_id=user.id, role="maintainer"),
            ProjectMember(project_id=theirs.id, user_id=other.id, role="owner"),
            TeamMember(team_id=team.id, user_id=user.id, role="owner"),
            ProjectStar(user_id=user.id, project_id=theirs.id),
            UserFollow(follower_id=other.id, followee_id=user.id),
            Identity(user_id=user.id, provider="github", provider_subject="12345"),
            UserReport(user_id=user.id, reporter_id=other.id, reason="spam", details="tattletale"),
            EmailMessage(
                user_id=user.id,
                category="security",
                template="password_reset",
                to_address=user.email,
                subject="Reset your password",
                status="failed",
                payload="fernet-body",
            ),
        ]
    )
    await db.commit()
    return user, [
        user.password_hash,
        user.totp_secret,
        user.totp_secret_hash,
        *codes,
        "fernet-body",
        "tattletale",
        "Private notes of the owner",
    ]


@pytest.mark.asyncio
async def test_the_archive(client, db, tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "avatar_storage_dir", tmp_path)
    user, secrets = await _account(db, tmp_path)
    session = await sign_in(client, db, user)
    refused = await client.post(EXPORT)
    assert refused.status_code == 403 and refused.json()["code"] == "sudo_required"
    session.sudo_expires_at = datetime.now(UTC) + timedelta(minutes=5)
    session.sudo_app = "account"
    await db.commit()

    response = await client.post(EXPORT)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert 'filename="hungernet-alex-' in response.headers["content-disposition"]
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    assert archive.testzip() is None

    def read(name: str):
        return json.loads(archive.read(f"{name}.json"))

    account = read("account")
    assert (account["username"], account["email"]) == ("alex", "alex@example.test")
    assert account["has_password"] is True
    owned, helped = sorted(read("projects"), key=lambda entry: entry["slug"])
    assert owned["description"] == "Mine" and helped["your_role"] == "maintainer"
    assert read("teams")[0]["team"] == {"slug": "night-shift", "name": "Night Shift"}
    assert read("followers")[0]["follower"]["username"] == "sam"
    assert read("starred_projects")[0]["project"]["slug"] == "other"
    assert read("linked_accounts")[0]["provider_subject"] == "12345"
    assert read("emails")[0]["subject"] == "Reset your password"
    assert {name for name in archive.namelist() if name.startswith("media/")} == {
        f"media/avatars/{'a' * 32}.png"
    }
    readme = archive.read("README.txt").decode()
    assert all(f"{source.file}.json" in readme for source in SOURCES)

    files = [archive.read(name).decode("utf-8", "ignore") for name in archive.namelist()]
    everything = "\n".join(files)
    for value in secrets:
        assert value not in everything

    assert await db.scalar(select(AuditEvent.id).where(AuditEvent.action == "user.data_exported"))


@pytest.mark.asyncio
async def test_exports_are_limited(client, db) -> None:
    await sign_in(client, db, await make_user(db, "alex"), sudo=True)
    statuses = [(await client.post(EXPORT)).status_code for _ in range(6)]
    assert statuses == [200] * 5 + [429]
