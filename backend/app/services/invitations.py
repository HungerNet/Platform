"""Asking people to join a team, maintain a project or take one over.

``ensure_can_ask`` and ``ask`` are for everything one person can make us send to another: they
keep it from becoming a way to flood somebody. ``invitations.unlimited`` lifts the limits for the
person asking, not the one on emails to the person asked.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import INVITATION_DAYS, Invitation, Project, Team, User
from app.services import inbox, notifications, throttle
from app.services.email import email_available
from app.services.project_service import Viewer

UNLIMITED = "invitations.unlimited"

ASKS_PER_HOUR = 30
"""By one person."""
ASKS_PER_PERSON = 3
"""By one person to another, in a week."""
EMAILS_PER_HOUR = 10
"""To one person, whoever asks. More only show up on the site."""


def is_open(invitation: Invitation) -> bool:
    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    return expires_at > datetime.now(UTC)


def _refuse(message: str, retry_after: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail={"code": "too_many_requests", "message": message},
        headers={"Retry-After": str(retry_after)},
    )


async def ensure_can_ask(db: AsyncSession, actor: User, recipient: User, *, viewer: Viewer) -> None:
    """403 or 429 unless ``actor`` may ask ``recipient`` something now. Counts as asking.
    ``viewer`` is ``actor`` with their permissions, from before anything was loaded."""
    if await email_available(db) and actor.email_verified_at is None:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "email_not_verified",
                "message": "Confirm your email address before you invite people",
            },
        )
    if UNLIMITED in viewer.permissions:
        return
    pair = f"{actor.id}:{recipient.id}"
    if not await throttle.allow("ask", pair, limit=ASKS_PER_PERSON, window_seconds=7 * 86_400):
        raise _refuse(
            f"You asked @{recipient.username} several times this week already",
            await throttle.retry_after("ask", pair),
        )
    if not await throttle.allow("asks", actor.id, limit=ASKS_PER_HOUR, window_seconds=3600):
        raise _refuse(
            "That's a lot of people at once. Try again in an hour.",
            await throttle.retry_after("asks", actor.id),
        )


async def email(db: AsyncSession, recipient: User, template: str, **context: Any) -> None:
    if await throttle.allow("ask-emails", recipient.id, limit=EMAILS_PER_HOUR, window_seconds=3600):
        await notifications.activity(db, recipient, template, **context)


async def invite(
    db: AsyncSession, target: Team | Project, user: User, *, by: User, viewer: Viewer, role: str
) -> None:
    """Invite ``user``, or renew their invitation (the caller commits)."""
    by_id = by.id
    invitation = next((i for i in target.invitations if i.user_id == user.id), None)
    if invitation is not None and is_open(invitation) and invitation.role == role:
        raise HTTPException(status_code=409, detail="That person is already invited")
    await ensure_can_ask(db, by, user, viewer=viewer)
    if invitation is None:
        invitation = Invitation(user_id=user.id)
        target.invitations.append(invitation)
    invitation.role = role
    invitation.invited_by_id = by_id
    invitation.created_at = datetime.now(UTC)
    invitation.expires_at = invitation.created_at + timedelta(days=INVITATION_DAYS)

    by_name = await notifications.name_of(db, by_id)
    if isinstance(target, Team):
        url = notifications.teams_url()
        inbox.add(db, user, "team", f"{by_name} invited you to {target.name}", url=url)
        await email(
            db,
            user,
            "team_invitation",
            team=target.name,
            invited_by=by_name,
            role=role,
            days=INVITATION_DAYS,
            url=url,
        )
    else:
        url = notifications.projects_url()
        inbox.add(
            db,
            user,
            "maintainer",
            f"{by_name} invited you to maintain {target.title}",
            url=url,
            image_url=target.icon_url,
            project_id=target.id,
        )
        await email(
            db,
            user,
            "project_invitation",
            project=target.title,
            invited_by=by_name,
            days=INVITATION_DAYS,
            url=url,
        )


def find(target: Team | Project, username: str) -> Invitation:
    invitation = next((i for i in target.invitations if i.user.username == username.lower()), None)
    if invitation is None:
        raise HTTPException(status_code=404, detail="That person isn't invited")
    return invitation
