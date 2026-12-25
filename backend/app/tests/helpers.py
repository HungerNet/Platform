"""Shared by the tests: requests, authenticator codes, and a stand-in for the mail server."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import struct
import time
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from zlib import compress, crc32

import httpx
from fastapi import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request

from app.api.v1.endpoints import invitations, projects
from app.core.config import APPLICATIONS, settings
from app.core.security import encrypt_secret
from app.db.models import EmailMessage, EmailSender, EmailTransport, Role, Session, User
from app.services.auth_service import AuthService
from app.services.email import process_due, set_transport_override
from app.services.email.transports import DeliveryResult, EmailDeliveryError, OutgoingEmail
from app.services.permission_service import PermissionService

PASSWORD = "cobalt river lantern! 82"


def totp_code(secret: str, *, steps: int = 0) -> str:
    """The authenticator's code now, or ``steps`` 30-second steps away (each works once)."""
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    counter = int(time.time() // 30) + steps
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


def make_request(
    origin: str | None = "https://account.hungernet.dev",
    *,
    method: str = "POST",
    path: str = "/api/v1/auth/login",
    user_agent: str = "auth test",
    cookie: str | None = None,
    client: str = "203.0.113.9",
) -> Request:
    headers = [(b"user-agent", user_agent.encode())]
    if origin:
        headers.append((b"origin", origin.encode()))
    if cookie:
        headers.append((b"cookie", cookie.encode()))
    return Request(
        {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method,
            "scheme": "https",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "headers": headers,
            "client": (client, 1234),
            "server": ("localhost", 443),
        }
    )


class Mailbox:
    """Collects delivered mail; ``fail_with`` makes the next deliveries fail."""

    provider = "test"

    def __init__(self) -> None:
        self.sent: list[OutgoingEmail] = []
        self.fail_with: EmailDeliveryError | None = None

    async def send(self, email: OutgoingEmail) -> DeliveryResult:
        if self.fail_with is not None:
            raise self.fail_with
        self.sent.append(email)
        return DeliveryResult(provider="test", provider_message_id=f"id-{len(self.sent)}")

    async def deliver(self, db: AsyncSession) -> list[OutgoingEmail]:
        """Send what's queued and return it."""
        before = len(self.sent)
        await process_due(db)
        return self.sent[before:]

    def to(self, address: str) -> list[OutgoingEmail]:
        return [email for email in self.sent if email.to_address == address]


async def set_up_email(db: AsyncSession, **sender: Any) -> Mailbox:
    """A connection and a default sender, delivering into the returned mailbox."""
    transport = EmailTransport(
        name="Test", kind="cloudflare", encrypted_api_token=encrypt_secret("cfat_test")
    )
    db.add(transport)
    await db.flush()
    values = {"address": "noreply@hungernet.dev", "display_name": "HungerNet", "is_default": True}
    db.add(EmailSender(transport_id=transport.id, **(values | sender)))
    await db.commit()
    mailbox = Mailbox()
    set_transport_override(lambda _row: mailbox)
    return mailbox


def link_token(email: OutgoingEmail) -> str:
    """The token in an emailed link's fragment."""
    match = re.search(r"#token=([A-Za-z0-9_-]+)", email.text)
    assert match, email.text
    return match.group(1)


async def templates(db: AsyncSession) -> list[str]:
    rows = await db.scalars(select(EmailMessage.template).order_by(EmailMessage.created_at))
    return list(rows)


async def make_user(db: AsyncSession, username: str, *nodes: str, **values: Any) -> User:
    """An account; permission ``nodes`` come from a role of its own. ``"*"``: a superuser."""
    member_role, superuser_role = await PermissionService.seed_system_roles(db)
    roles = [member_role]
    if "*" in nodes:
        roles.append(superuser_role)
        values["is_superuser"] = True
    elif nodes:
        rows = await PermissionService.ensure_permission_rows(db)
        role = Role(key=f"role-{username}", name=f"Role of {username}")
        role.permissions = [row for row in rows if row.key in nodes]
        roles.append(role)
    defaults: dict[str, Any] = {
        "display_name": username.title(),
        "email": f"{username}@example.test",
        "email_verified_at": datetime.now(UTC),
    }
    user = User(username=username, roles=roles, **(defaults | values))
    db.add(user)
    await db.commit()
    return user


async def sign_in(
    client: httpx.AsyncClient,
    db: AsyncSession,
    user: User,
    *,
    sudo: bool = False,
    app: str = "account",
) -> Session:
    """Give the browser a session of ``user``, with its CSRF token (and Sudo Mode), on the site
    of ``app``."""
    client.headers["Origin"] = APPLICATIONS[app].origin
    token, session = await AuthService.issue_session(db, user=user)
    if sudo:
        session.sudo_expires_at = datetime.now(UTC) + timedelta(minutes=5)
        session.sudo_app = app
    session.request_app = app  # for tests that call an endpoint directly
    await db.commit()
    client.cookies.clear()
    client.cookies.set(settings.session_cookie_name, token, domain="api.hungernet.dev")
    client.cookies.set(settings.csrf_cookie_name, "csrf-value", domain="api.hungernet.dev")
    client.headers["X-CSRF-Token"] = "csrf-value"
    return session


async def listed(db: AsyncSession, **filters: Any) -> list[Any]:
    """``GET /projects`` with these filters."""
    return await projects.list_projects(Response(), db=db, **filters)


async def accept_invitations(db: AsyncSession, user: Any) -> None:
    for invitation in await invitations.list_invitations(user, db):
        await invitations.accept_invitation(invitation.id, user, db)


def routes(router: Any) -> Iterator[Any]:
    """Every route of a router, including those of routers it includes."""
    for route in router.routes:
        nested = getattr(route, "original_router", None)
        if nested is not None:
            yield from routes(nested)
        else:
            yield route


def png(*metadata: bytes) -> bytes:
    """A real one-pixel PNG, with ``metadata`` in text chunks."""

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", crc32(kind + body))

    return b"".join(
        (
            b"\x89PNG\r\n\x1a\n",
            chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 0, 0, 0, 0)),
            *(chunk(b"tEXt", text) for text in metadata),
            chunk(b"IDAT", compress(b"\0\0")),
            chunk(b"IEND", b""),
        )
    )
