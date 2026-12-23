"""Account emails: who gets which message, and when.

Everything here queues mail through ``app.services.email`` and returns whether a message will
go out (False when email isn't set up, the address isn't verified or is suppressed, or the person
turned that kind of mail off). Notices never raise: a sign-in or a settings change never fails
because an email couldn't be queued. The caller commits.
"""

from __future__ import annotations

import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.client_ip import client_ip
from app.core.config import APPLICATIONS
from app.db.models import EmailMessage, Identity, Session, User
from app.services import account_tokens
from app.services.email import get_settings, mask_email, queue_email, verified_address
from app.services.email.templates import account_link

logger = logging.getLogger("hungernet.api")
HUB = APPLICATIONS["hungernet"].origin


def when(moment: datetime | None = None) -> str:
    return (moment or datetime.now(UTC)).astimezone(UTC).strftime("%d %b %Y, %H:%M UTC")


def describe_device(user_agent: str | None) -> str:
    """ "Firefox on Windows" from a user-agent string (best effort)."""
    agent = user_agent or ""
    browser = "Browser"
    for pattern, name in (
        (r"Edg/", "Edge"),
        (r"OPR/|Opera", "Opera"),
        (r"Firefox/", "Firefox"),
        (r"Chrome/|CriOS/", "Chrome"),
        (r"Safari/", "Safari"),
    ):
        if re.search(pattern, agent):
            browser = name
            break
    system = None
    for pattern, name in (
        (r"iPhone|iPad|iPod", "iOS"),
        (r"Android", "Android"),
        (r"CrOS", "ChromeOS"),
        (r"Windows", "Windows"),
        (r"Mac OS X|Macintosh", "macOS"),
        (r"Linux", "Linux"),
    ):
        if re.search(pattern, agent):
            system = name
            break
    return f"{browser} on {system}" if system else browser


def _queued(message: EmailMessage | None) -> bool:
    return message is not None and message.status == "queued"


async def _safely(db: AsyncSession, coro: Any) -> bool:
    """Queue inside a savepoint: mail must never break the action that triggered it."""
    try:
        await db.flush()  # a problem in the caller's own changes is the caller's to handle
    except Exception:
        coro.close()
        raise
    try:
        async with db.begin_nested():
            return _queued(await coro)
    except Exception:
        logger.exception("notification_failed")
        return False


# Links and codes -----------------------------------------------------------------------------


async def send_verification(db: AsyncSession, user: User) -> bool:
    if not user.email:
        return False
    token, _ = await account_tokens.issue_link(db, user, "verify_email", email=user.email)
    message = await queue_email(
        db,
        template="verify_email",
        to=user.email,
        user=user,
        context={
            "email": user.email,
            "url": account_link(f"verify-email#token={token}"),
            "expires_hours": 48,
        },
        expires_in=account_tokens.LIFETIMES["verify_email"],
    )
    return _queued(message)


async def send_email_change(
    db: AsyncSession, user: User, new_email: str, *, notify_current: bool = True
) -> bool:
    """A confirmation link to the new address and (unless resending) a warning to the old one."""
    token, _ = await account_tokens.issue_link(db, user, "email_change", email=new_email)
    message = await queue_email(
        db,
        template="email_change_confirm",
        to=new_email,
        context={
            "email": new_email,
            "url": account_link(f"verify-email#token={token}"),
            "expires_hours": 48,
        },
        expires_in=account_tokens.LIFETIMES["email_change"],
    )
    if not _queued(message):
        await account_tokens.cancel_email_change(db, user)
        return False
    if notify_current:
        await security_notice(db, user, "email_change_requested", new_email=mask_email(new_email))
    return True


async def send_password_reset(db: AsyncSession, user: User) -> bool:
    """A reset link to the account's address. Using it proves the address, so it also goes to
    one that isn't verified yet, unless a provider is linked: someone who signed up with an
    address that isn't theirs could keep that link after its real owner took the account over.
    """
    verified = verified_address(user) is not None
    if not user.is_active or not user.email:
        return False
    if not verified and await db.scalar(
        select(Identity.id).where(Identity.user_id == user.id).limit(1)
    ):
        return False
    token, _ = await account_tokens.issue_link(db, user, "password_reset", email=user.email)
    message = await queue_email(
        db,
        template="password_reset",
        to=user.email,
        user=user,
        context={
            "name": user.display_name if verified else None,
            "url": account_link(f"reset-password#token={token}"),
            "expires_minutes": 60,
            "has_password": bool(user.password_hash),
        },
        expires_in=account_tokens.LIFETIMES["password_reset"],
    )
    return _queued(message)


async def send_sudo_code(db: AsyncSession, user: User) -> bool:
    address = verified_address(user)
    if address is None:
        return False
    code = await account_tokens.issue_code(db, user)
    message = await queue_email(
        db,
        template="sudo_code",
        to=address,
        user=user,
        context={"name": user.display_name, "code": code, "expires_minutes": 10},
        expires_in=account_tokens.LIFETIMES["sudo_code"],
    )
    return _queued(message)


# Notices -------------------------------------------------------------------------------------


async def security_notice(
    db: AsyncSession, user: User, template: str, *, to: str | None = None, **context: Any
) -> bool:
    """A security notice to the account's verified address (or ``to``, e.g. the old address)."""
    address = to or verified_address(user)
    if address is None:
        return False
    return await _safely(
        db,
        queue_email(
            db,
            template=template,
            to=address,
            user=user,
            to_name=user.display_name,
            context={"name": user.display_name, "when": when(), **context},
        ),
    )


async def activity(db: AsyncSession, user: User, template: str, **context: Any) -> bool:
    address = verified_address(user)
    if address is None:
        return False
    return await _safely(
        db,
        queue_email(
            db,
            template=template,
            to=address,
            user=user,
            context={"name": user.display_name, **context},
        ),
    )


async def sign_in_alert(
    db: AsyncSession, user: User, session: Session, *, request: Any = None, method: str
) -> bool:
    """Email the account when it signs in from a device (browser) it hasn't used recently.

    Devices are compared by their user-agent over the last 90 days; nothing about the visitor
    is stored for this. The IP address only appears in the email itself.
    """
    if verified_address(user) is None:
        return False
    if not (await get_settings(db)).sign_in_alerts:
        return False
    cutoff = datetime.now(UTC) - timedelta(days=90)
    previous = list(
        (
            await db.scalars(
                select(Session.device_label).where(
                    Session.user_id == user.id,
                    Session.id != session.id,
                    Session.created_at > cutoff,
                )
            )
        ).all()
    )
    if not previous:
        return False  # first sign-in of a new account
    if session.device_label in previous:
        return False
    return await _safely(
        db,
        queue_email(
            db,
            template="new_sign_in",
            to=user.email or "",
            user=user,
            context={
                "name": user.display_name,
                "when": when(),
                "device": describe_device(session.device_label),
                "ip": client_ip(request) if request is not None else "unknown",
                "method": method,
            },
        ),
    )


async def name_of(db: AsyncSession, user_id: str) -> str:
    return await db.scalar(select(User.display_name).where(User.id == user_id)) or "Someone"


def projects_url() -> str:
    return f"{HUB}/me/projects"


def teams_url() -> str:
    return f"{HUB}/me/teams"


def team_url(slug: str) -> str:
    return f"{HUB}/team/{slug}"
