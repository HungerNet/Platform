"""Teams: accounts that own projects together.

Public
  GET  /teams?member=<username>          teams a person belongs to
  GET  /teams/{slug}                     a team and its members (projects: /projects?team=)

Signed in (mutations need CSRF)
  GET    /teams/mine                     your teams
  POST   /teams                          create a team (you become its owner)
  PUT    /teams/{slug}                   name and description (owner, admin)
  POST   /teams/{slug}/members           invite someone (owner, admin; only the owner
                                         invites admins). They join by accepting: invitations.py
  DELETE /teams/{slug}/invitations/{user} take an invitation back (owner, admin)
  PATCH  /teams/{slug}/members/{user}    change a role (owner)
  DELETE /teams/{slug}/members/{user}    remove someone (owner, admin) or leave
  POST   /teams/{slug}/owner             hand ownership to another member (owner, in Sudo Mode)
  DELETE /teams/{slug}                   delete (owner, in Sudo Mode); its projects stay with
                                         their owners

Moderators (``admin.projects.manage``) may do everything an owner can.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, get_db, require_csrf, require_sudo
from app.db.models import AuditEvent, Project, Team, TeamMember, User
from app.db.session import lock_row
from app.schemas.team import (
    TeamInvitation,
    TeamMemberRequest,
    TeamOwnerRequest,
    TeamPerson,
    TeamResponse,
    TeamRoleRequest,
    TeamWriteRequest,
)
from app.services import invitations
from app.services.project_service import Viewer, can_moderate, slugify

router = APIRouter(tags=["teams"])
mutation = [Depends(require_csrf)]
# Giving a team away or deleting it can't be undone, so it takes Sudo Mode.
sensitive = [*mutation, Depends(require_sudo)]

MAX_OWNED_TEAMS = 10
MAX_TEAM_MEMBERS = 100
ROLE_ORDER = {"owner": 0, "admin": 1, "member": 2}
# Paths under /teams that a team slug may not take.
RESERVED_SLUGS = {"mine", "new"}


def _audit(db: AsyncSession, actor: Viewer, action: str, team: Team, details: str) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action=action,
            target_type="team",
            target_id=team.id,
            details=details[:2000],
        )
    )


def _role(team: Team, viewer: Viewer | None) -> str | None:
    if viewer is None:
        return None
    role = next((m.role for m in team.members if m.user_id == viewer.id), None)
    return role or ("moderator" if can_moderate(viewer) else None)


def _response(team: Team, viewer: Viewer | None = None) -> TeamResponse:
    members = sorted(
        (
            TeamPerson(
                username=member.user.username,
                display_name=member.user.display_name,
                avatar_url=member.user.avatar_url,
                role=member.role,
            )
            for member in team.members
            if member.user is not None
        ),
        key=lambda person: (ROLE_ORDER.get(person.role, 3), person.display_name.lower()),
    )
    return TeamResponse(
        id=team.id,
        slug=team.slug,
        name=team.name,
        description=team.description,
        created_at=team.created_at,
        members=members,
        viewer_role=_role(team, viewer),
        invitations=[
            TeamInvitation(
                username=invitation.user.username,
                display_name=invitation.user.display_name,
                avatar_url=invitation.user.avatar_url,
                role=invitation.role,
                expires_at=invitation.expires_at,
            )
            for invitation in team.invitations
            if invitation.user is not None and invitations.is_open(invitation)
        ]
        if _role(team, viewer) in ("owner", "admin", "moderator")
        else [],
    )


async def _load(db: AsyncSession, slug: str) -> Team:
    team = await db.scalar(
        select(Team).where(Team.slug == slug.lower()).execution_options(populate_existing=True)
    )
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    return team


def _require(team: Team, viewer: Viewer, *roles: str) -> str:
    role = _role(team, viewer)
    if role is None or (role != "moderator" and role not in roles):
        raise HTTPException(status_code=403, detail="You can't manage this team")
    return role


@router.get("/teams", response_model=list[TeamResponse])
async def list_teams(
    member: Annotated[str, Query(min_length=1, max_length=69)],
    db: AsyncSession = Depends(get_db),
) -> list[TeamResponse]:
    teams = await db.scalars(
        select(Team)
        .where(
            Team.members.any(
                TeamMember.user.has(
                    # People can hide their teams from their profile.
                    (User.username == member.lower())
                    & User.show_teams.is_(True)
                    & (User.profile_visibility == "public")
                )
            )
        )
        .order_by(func.lower(Team.name))
    )
    return [_response(team) for team in teams.unique().all()]


@router.get("/teams/mine", response_model=list[TeamResponse])
async def my_teams(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[TeamResponse]:
    viewer = Viewer.of(user)
    teams = await db.scalars(
        select(Team)
        .where(Team.members.any(TeamMember.user_id == user.id))
        .order_by(func.lower(Team.name))
    )
    return [_response(team, viewer) for team in teams.unique().all()]


@router.post(
    "/teams",
    response_model=TeamResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_team(
    payload: TeamWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    if not can_moderate(viewer):
        await lock_row(db, User, viewer.id)
        owned = await db.scalar(
            select(func.count())
            .select_from(TeamMember)
            .where(TeamMember.user_id == viewer.id, TeamMember.role == "owner")
        )
        if (owned or 0) >= MAX_OWNED_TEAMS:
            raise HTTPException(
                status_code=409, detail=f"You can own up to {MAX_OWNED_TEAMS} teams"
            )
    slug = (payload.slug or slugify(payload.name))[:48].strip("-") or "team"
    if slug in RESERVED_SLUGS:
        raise HTTPException(status_code=409, detail="That team URL is reserved")
    if await db.scalar(select(Team.id).where(Team.slug == slug)) is not None:
        raise HTTPException(status_code=409, detail="That team URL is taken")
    team = Team(slug=slug, name=payload.name, description=payload.description, members=[])
    team.members.append(TeamMember(user_id=viewer.id, role="owner"))
    db.add(team)
    await db.flush()
    _audit(db, viewer, "team.created", team, f"Created {team.name}")
    await db.commit()
    return _response(await _load(db, slug), viewer)


@router.get("/teams/{slug}", response_model=TeamResponse)
async def get_team(slug: str, db: AsyncSession = Depends(get_db)) -> TeamResponse:
    return _response(await _load(db, slug))


@router.put("/teams/{slug}", response_model=TeamResponse, dependencies=mutation)
async def update_team(
    slug: str,
    payload: TeamWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    team = await _load(db, slug)
    _require(team, viewer, "owner", "admin")
    team.name = payload.name
    team.description = payload.description
    _audit(db, viewer, "team.updated", team, f"Updated {team.name}")
    await db.commit()
    return _response(await _load(db, slug), viewer)


@router.post("/teams/{slug}/members", response_model=TeamResponse, dependencies=mutation)
async def invite_team_member(
    slug: str,
    payload: TeamMemberRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    team = await _load(db, slug)
    role = _require(team, viewer, "owner", "admin")
    if payload.role == "admin" and role not in ("owner", "moderator"):
        raise HTTPException(status_code=403, detail="Only the team owner can invite admins")
    if len(team.members) >= MAX_TEAM_MEMBERS:
        raise HTTPException(status_code=409, detail="This team is full")
    member = await db.scalar(
        select(User).where(User.username == payload.username.lower(), User.is_active.is_(True))
    )
    if member is None:
        raise HTTPException(status_code=404, detail="No active account has that username")
    if any(existing.user_id == member.id for existing in team.members):
        raise HTTPException(status_code=409, detail="That person is already in the team")
    await invitations.invite(db, team, member, by=user, viewer=viewer, role=payload.role)
    _audit(db, viewer, "team.member_invited", team, f"Invited @{member.username} ({payload.role})")
    await db.commit()
    return _response(await _load(db, slug), viewer)


@router.delete(
    "/teams/{slug}/invitations/{username}", response_model=TeamResponse, dependencies=mutation
)
async def withdraw_team_invitation(
    slug: str,
    username: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    team = await _load(db, slug)
    role = _require(team, viewer, "owner", "admin")
    invitation = invitations.find(team, username)
    if invitation.role == "admin" and role not in ("owner", "moderator"):
        raise HTTPException(status_code=403, detail="Only the team owner can do that")
    team.invitations.remove(invitation)
    _audit(db, viewer, "team.invitation_withdrawn", team, f"No longer invites @{username.lower()}")
    await db.commit()
    return _response(await _load(db, slug), viewer)


def _member(team: Team, username: str) -> TeamMember:
    member = next(
        (m for m in team.members if m.user is not None and m.user.username == username.lower()),
        None,
    )
    if member is None:
        raise HTTPException(status_code=404, detail="Not a member of this team")
    return member


@router.patch(
    "/teams/{slug}/members/{username}", response_model=TeamResponse, dependencies=mutation
)
async def change_team_role(
    slug: str,
    username: str,
    payload: TeamRoleRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    team = await _load(db, slug)
    _require(team, viewer, "owner")
    member = _member(team, username)
    if member.role == "owner":
        raise HTTPException(status_code=409, detail="Hand over ownership first")
    member.role = payload.role
    _audit(db, viewer, "team.role_changed", team, f"@{username.lower()} is now {payload.role}")
    await db.commit()
    return _response(await _load(db, slug), viewer)


@router.delete(
    "/teams/{slug}/members/{username}", response_model=TeamResponse, dependencies=mutation
)
async def remove_team_member(
    slug: str,
    username: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    team = await _load(db, slug)
    member = _member(team, username)
    if member.user_id != viewer.id:
        role = _require(team, viewer, "owner", "admin")
        # Admins remove members; only the owner removes admins.
        if member.role == "admin" and role not in ("owner", "moderator"):
            raise HTTPException(status_code=403, detail="Only the team owner can remove admins")
    if member.role == "owner":
        raise HTTPException(status_code=409, detail="Hand over ownership before leaving")
    team.members.remove(member)
    _audit(db, viewer, "team.member_removed", team, f"Removed @{username.lower()}")
    await db.commit()
    return _response(await _load(db, slug), viewer)


@router.post("/teams/{slug}/owner", response_model=TeamResponse, dependencies=sensitive)
async def transfer_team(
    slug: str,
    payload: TeamOwnerRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TeamResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    team = await _load(db, slug)
    _require(team, viewer, "owner")
    target = _member(team, payload.username)
    for member in team.members:
        if member.role == "owner":
            member.role = "admin"
    target.role = "owner"
    _audit(db, viewer, "team.owner_changed", team, f"@{payload.username.lower()} owns the team")
    await db.commit()
    return _response(await _load(db, slug), viewer)


@router.delete("/teams/{slug}", status_code=204, dependencies=sensitive)
async def delete_team(
    slug: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    viewer = Viewer.of(user)
    assert viewer is not None
    team = await _load(db, slug)
    _require(team, viewer, "owner")
    # Projects keep their own owner and maintainers; they just leave the team.
    await db.execute(
        update(Project)
        .where(Project.team_id == team.id)
        .values(team_id=None)
        .execution_options(synchronize_session=False)
    )
    _audit(db, viewer, "team.deleted", team, f"Deleted {team.name}")
    await db.delete(team)
    await db.commit()
