"""Your invitations to teams, and to maintain projects.

They are made in ``teams.py`` and ``projects.py``. Nothing changes until the person accepts, and
they lapse after ``INVITATION_DAYS``.

  GET  /invitations                 the open ones
  POST /invitations/{id}/accept     join
  POST /invitations/{id}/decline    turn it down
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.teams import MAX_TEAM_MEMBERS
from app.core.deps import get_current_user, get_db, require_csrf
from app.db.models import AuditEvent, Invitation, ProjectMember, Team, TeamMember, User
from app.db.session import lock_row
from app.schemas.invitation import InvitationResponse
from app.schemas.project import ProjectPerson, ProjectRef, TeamRef
from app.services import inbox, notifications
from app.services.invitations import is_open

router = APIRouter(tags=["invitations"])
mutation = [Depends(require_csrf)]
_LOADED = (selectinload(Invitation.team), selectinload(Invitation.project))


def _response(invitation: Invitation) -> InvitationResponse:
    team, project, by = invitation.team, invitation.project, invitation.invited_by
    return InvitationResponse(
        id=invitation.id,
        team=TeamRef(slug=team.slug, name=team.name) if team else None,
        project=ProjectRef(
            id=project.id,
            slug=project.slug,
            title=project.title,
            listing=project.listing,
            icon_url=project.icon_url,
        )
        if project
        else None,
        role=invitation.role,
        invited_by=ProjectPerson(
            username=by.username,
            display_name=by.display_name,
            avatar_url=by.avatar_url,
            role="inviter",
        )
        if by
        else None,
        created_at=invitation.created_at,
        expires_at=invitation.expires_at,
    )


async def _mine(db: AsyncSession, invitation_id: str, user_id: str) -> Invitation:
    invitation = await db.scalar(
        select(Invitation)
        .where(Invitation.id == invitation_id, Invitation.user_id == user_id)
        .options(*_LOADED)
        .execution_options(populate_existing=True)
    )
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    return invitation


def _answered(db: AsyncSession, invitation: Invitation, *, accepted: bool) -> None:
    """For the activity log, and a note to whoever invited them."""
    team, project = invitation.team, invitation.project
    user = invitation.user
    action = "member_added" if accepted else "invitation_declined"
    outcome = "joined as" if accepted else "declined to be"
    if team is not None:
        kind, target_id, name, url = "team", team.id, team.name, notifications.team_url(team.slug)
    else:
        assert project is not None
        kind, target_id, name = "project", project.id, project.title
        url = notifications.projects_url()
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action=f"{kind}.{action}",
            target_type=kind,
            target_id=target_id,
            details=f"@{user.username} {outcome} {invitation.role}",
        )
    )
    if invitation.invited_by is not None:
        inbox.add(
            db,
            invitation.invited_by,
            "team" if team is not None else "maintainer",
            f"{user.display_name} {'joined' if accepted else 'declined to join'} {name}",
            url=url,
            image_url=project.icon_url if project else None,
            project_id=project.id if project else None,
        )


@router.get("/invitations", response_model=list[InvitationResponse])
async def list_invitations(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[InvitationResponse]:
    rows = await db.scalars(
        select(Invitation)
        .where(Invitation.user_id == user.id)
        .options(*_LOADED)
        .order_by(Invitation.created_at.desc())
    )
    return [_response(invitation) for invitation in rows if is_open(invitation)]


@router.post(
    "/invitations/{invitation_id}/accept",
    response_model=InvitationResponse,
    dependencies=mutation,
)
async def accept_invitation(
    invitation_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> InvitationResponse:
    user_id = user.id
    invitation = await _mine(db, invitation_id, user_id)
    if not is_open(invitation):
        await db.delete(invitation)
        await db.commit()
        raise HTTPException(status_code=410, detail="This invitation has expired")
    result = _response(invitation)
    team, project = invitation.team, invitation.project
    members: list[TeamMember] | list[ProjectMember] = []
    if team is not None:
        members = team.members
        await lock_row(db, Team, team.id)
        count = await db.scalar(
            select(func.count()).select_from(TeamMember).where(TeamMember.team_id == team.id)
        )
        if (count or 0) >= MAX_TEAM_MEMBERS:
            raise HTTPException(status_code=409, detail="This team is full")
    elif project is not None:
        members = project.members
    if not any(member.user_id == user_id for member in members):
        if team is not None:
            team.members.append(TeamMember(user_id=user_id, role=invitation.role))
        elif project is not None:
            project.members.append(ProjectMember(user_id=user_id, role=invitation.role))
        _answered(db, invitation, accepted=True)
    await db.delete(invitation)
    await db.commit()
    return result


@router.post("/invitations/{invitation_id}/decline", status_code=204, dependencies=mutation)
async def decline_invitation(
    invitation_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    invitation = await _mine(db, invitation_id, user.id)
    _answered(db, invitation, accepted=False)
    await db.delete(invitation)
    await db.commit()
