"""Deleting an account: what goes with it, and the delete itself.

Used by ``DELETE /users/me`` (the person themselves). Projects the account owns would be left
without an owner, so they are deleted with it; the plan lists them first so the person can
offer them to someone else. A team the account owns with nobody else in it is deleted too,
but a team that still has other members blocks the deletion until its ownership is handed
on, and so does being the last active superuser.

Everything tied to the user row (sessions, sign-in links, follows, stars, memberships, reports
about them, ownership offers) goes by cascade. Audit entries they made stay without the actor.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    AppRefreshToken,
    AuditEvent,
    EmailMessage,
    MinecraftPlayer,
    OAuthTransaction,
    Project,
    ProjectMember,
    Team,
    TeamMember,
    User,
)
from app.services.media_service import delete_image
from app.services.notifications import security_notice
from app.services.permission_service import is_superuser, other_active_superusers


@dataclass
class DeletionPlan:
    projects: list[Project] = field(default_factory=list)
    """Projects the account owns; deleted with it."""
    teams: list[Team] = field(default_factory=list)
    """Teams the account owns alone; deleted with it."""
    blocking_teams: list[Team] = field(default_factory=list)
    """Teams the account owns that have other members: hand them on first."""
    last_superuser: bool = False

    @property
    def blocked(self) -> bool:
        return self.last_superuser or bool(self.blocking_teams)


async def deletion_plan(db: AsyncSession, user: User) -> DeletionPlan:
    plan = DeletionPlan()
    plan.projects = list(
        (
            await db.scalars(
                select(Project)
                .join(ProjectMember, ProjectMember.project_id == Project.id)
                .where(ProjectMember.user_id == user.id, ProjectMember.role == "owner")
                .order_by(Project.title)
            )
        ).all()
    )
    owned_teams = (
        await db.scalars(
            select(Team)
            .join(TeamMember, TeamMember.team_id == Team.id)
            .where(TeamMember.user_id == user.id, TeamMember.role == "owner")
            .order_by(Team.name)
        )
    ).all()
    for team in owned_teams:
        others = [member for member in team.members if member.user_id != user.id]
        (plan.blocking_teams if others else plan.teams).append(team)
    plan.last_superuser = (
        user.is_active and is_superuser(user) and await other_active_superusers(db, user.id) == 0
    )
    return plan


async def delete_account(db: AsyncSession, user: User, plan: DeletionPlan) -> None:
    """Delete ``user`` and everything in ``plan``. The caller checks ``plan.blocked`` first."""
    files: list[tuple[str | None, str]] = [
        (user.avatar_url, "avatars"),
        (user.profile_background_url, "backgrounds"),
    ]
    for project in plan.projects:
        files += [(project.icon_url, "projects"), (project.banner_url, "projects")]
        files += [(image.url, "projects") for image in project.images]
        await db.delete(project)
    for team in plan.teams:
        # Projects in the team that someone else owns stay; they just leave the team.
        await db.execute(
            update(Project)
            .where(Project.team_id == team.id)
            .values(team_id=None)
            .execution_options(synchronize_session=False)
        )
        await db.delete(team)
    await db.execute(delete(AppRefreshToken).where(AppRefreshToken.user_id == user.id))
    await db.execute(delete(OAuthTransaction).where(OAuthTransaction.user_id == user.id))
    # Their Minecraft players stay on the servers' leaderboards, no longer tied to anyone.
    await db.execute(
        update(MinecraftPlayer)
        .where(MinecraftPlayer.user_id == user.id)
        .values(user_id=None, linked_at=None, show_on_profile=True)
        .execution_options(synchronize_session=False)
    )
    await db.execute(
        update(AuditEvent).where(AuditEvent.actor_user_id == user.id).values(actor_user_id=None)
    )
    # The email log goes with the account, except the goodbye note itself.
    await db.execute(delete(EmailMessage).where(EmailMessage.user_id == user.id))
    await security_notice(db, user, "account_deleted", username=user.username)
    await db.execute(
        update(EmailMessage).where(EmailMessage.user_id == user.id).values(user_id=None)
    )
    db.add(
        AuditEvent(
            actor_user_id=None,
            action="user.self_deleted",
            target_type="user",
            target_id=user.id,
            details=(
                f"Account deleted by its owner, with {len(plan.projects)} project(s) "
                f"and {len(plan.teams)} team(s)"
            ),
        )
    )
    await db.delete(user)
    await db.commit()
    for url, kind in files:
        delete_image(url, kind)  # type: ignore[arg-type]
