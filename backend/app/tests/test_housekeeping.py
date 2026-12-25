"""What the API clears away by itself, and what may be cached."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import select

from app import main
from app.core.config import settings
from app.db.models import AppRefreshToken, AuditEvent, Project, Session, User
from app.services import maintenance
from app.tests.helpers import make_user, sign_in

API = "/api/v1"
NOW = datetime.now(UTC)


def _ago(days: float) -> datetime:
    return NOW - timedelta(days=days)


def _session(user: User, name: str, **values: datetime) -> Session:
    defaults = {"expires_at": _ago(-60), "last_seen_at": NOW, "created_at": _ago(80)}
    return Session(id=name, user_id=user.id, token_hash=name, **(defaults | values))


def _token(session: Session, name: str, **values: object) -> AppRefreshToken:
    return AppRefreshToken(
        id=name,
        session_id=session.id,
        user_id=session.user_id,
        client_id="hungersmp",
        token_hash=name,
        **({"expires_at": _ago(-60)} | values),
    )


@pytest.mark.asyncio
async def test_sign_ins_are_cleared_a_month_after_they_ended(db, sessions) -> None:
    user = await make_user(db, "alex")
    idle = settings.session_idle_days
    live = _session(user, "live")
    signed_out_long_ago = _session(user, "revoked-old", revoked_at=_ago(31))
    db.add_all(
        [
            live,
            signed_out_long_ago,
            _session(user, "revoked", revoked_at=_ago(29)),
            _session(user, "expired", expires_at=_ago(29)),
            _session(user, "expired-old", expires_at=_ago(31)),
            _session(user, "idle", last_seen_at=_ago(idle + 29)),
            _session(user, "idle-old", last_seen_at=_ago(idle + 31)),
        ]
    )
    await db.flush()
    db.add_all(
        [
            _token(live, "replaced-old", revoked_at=_ago(31)),
            _token(live, "replaced", revoked_at=_ago(29), parent_id="replaced-old"),
            _token(live, "current", parent_id="replaced"),
            _token(signed_out_long_ago, "of-an-old-session"),
        ]
    )
    await db.commit()

    await maintenance.purge(sessions)

    assert set(await db.scalars(select(Session.id))) == {"live", "revoked", "expired", "idle"}
    # The last ones are what tells a stolen token from a lost reply.
    assert set(await db.scalars(select(AppRefreshToken.id))) == {"replaced", "current"}


@pytest.mark.asyncio
async def test_the_activity_log_is_kept_unless_told_otherwise(db, sessions, monkeypatch) -> None:
    for name, age in (("old", 400), ("new", 300)):
        db.add(
            AuditEvent(id=name, action="x", target_type="user", target_id="1", created_at=_ago(age))
        )
    await db.commit()
    await maintenance.purge(sessions)
    assert set(await db.scalars(select(AuditEvent.id))) == {"old", "new"}
    monkeypatch.setattr(settings, "audit_retention_days", 365)
    await maintenance.purge(sessions)
    assert set(await db.scalars(select(AuditEvent.id))) == {"new"}


@pytest.mark.asyncio
async def test_only_sessions_that_still_count_are_listed(client, db) -> None:
    root = await make_user(db, "root", "*")
    db.add_all(
        [
            _session(root, "expired", expires_at=_ago(1)),
            _session(root, "idle", last_seen_at=_ago(settings.session_idle_days + 1)),
            _session(root, "other"),
        ]
    )
    current = await sign_in(client, db, root)
    listed = (await client.get(f"{API}/users/me/sessions")).json()
    assert {item["id"] for item in listed} == {current.id, "other"}
    await sign_in(client, db, root, app="admin")
    assert (await client.get(f"{API}/admin/overview")).json()["active_sessions"] == 3


@pytest.mark.asyncio
async def test_browsers_keep_uploaded_pictures(client) -> None:
    picture = Path(main.avatar_storage_dir) / f"{uuid4().hex}.png"
    picture.write_bytes(b"picture")
    try:
        found = await client.get(f"/media/{picture.name}")
        again = await client.get(
            f"/media/{picture.name}", headers={"If-None-Match": found.headers["etag"]}
        )
    finally:
        picture.unlink()
    assert (found.status_code, again.status_code) == (200, 304)
    for response in (found, again):
        assert "max-age=31536000" in response.headers["cache-control"]
        assert "immutable" in response.headers["cache-control"]
    # A picture that isn't there may still come.
    missing = await client.get(f"/media/{picture.name}")
    assert (missing.status_code, missing.headers["cache-control"]) == (404, "no-store")


@pytest.mark.asyncio
async def test_visitors_may_reuse_the_directory_for_a_minute(client, db) -> None:
    db.add(Project(slug="vigil", title="Vigil", description="A mod", state="published"))
    await db.commit()
    paths = ("/projects", "/projects/meta", "/projects/vigil")
    for path in paths:
        response = await client.get(f"{API}{path}")
        assert response.headers["cache-control"] == "public, max-age=60", path
        vary = response.headers.get_list("vary", split_commas=True)
        assert {"Cookie", "Authorization"} <= set(vary), path
    assert (await client.get(f"{API}/projects/none")).headers["cache-control"] == "no-store"
    # People see their own changes at once.
    await sign_in(client, db, await make_user(db, "alex"))
    for path in paths:
        assert (await client.get(f"{API}{path}")).headers["cache-control"] == "no-store", path
