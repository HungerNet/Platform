"""The landing page counters and the audit log."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import (
    get_db,
    require_permission,
)
from app.db.base import Base
from app.db.models import (
    AuditEvent,
    Project,
    Role,
    Session,
    User,
)
from app.schemas.admin import (
    AuditActorResponse,
    AuditEventPage,
    AuditEventResponse,
)

router = APIRouter()


@router.get("/overview")
async def overview(db: AsyncSession = Depends(get_db)) -> dict[str, int]:
    """Small counters for the admin landing page (admin.access is enough)."""
    now = datetime.now(UTC)

    async def count(model: type[Base], *conditions: ColumnElement[bool]) -> int:
        return await db.scalar(select(func.count()).select_from(model).where(*conditions)) or 0

    return {
        "users": await count(User),
        "disabled_users": await count(User, User.is_active.is_(False)),
        "active_sessions": await count(
            Session, Session.revoked_at.is_(None), Session.expires_at > now
        ),
        "roles": await count(Role),
        "projects": await count(Project),
    }


@router.get("/audit-events", response_model=AuditEventPage)
async def list_audit_events(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100000),
    q: str | None = Query(default=None, max_length=120),
    action: str | None = Query(default=None, max_length=128),
    actor: str | None = Query(default=None, max_length=69),
    target_id: str | None = Query(default=None, max_length=36),
    since: datetime | None = None,
    until: datetime | None = None,
    _: User = Depends(require_permission("admin.audit.read")),
    db: AsyncSession = Depends(get_db),
) -> AuditEventPage:
    """Filterable audit log. ``action`` matches a prefix (``role.`` or ``role.assigned``)."""
    conditions: list[ColumnElement[bool]] = []
    if action:
        conditions.append(AuditEvent.action.startswith(action))
    if target_id:
        conditions.append(AuditEvent.target_id == target_id)
    if since:
        conditions.append(AuditEvent.created_at >= since)
    if until:
        conditions.append(AuditEvent.created_at <= until)
    if actor:
        actor_id = await db.scalar(
            select(User.id).where((User.username == actor.lower()) | (User.id == actor))
        )
        conditions.append(AuditEvent.actor_user_id == (actor_id or "-"))
    if q and q.strip():
        needle = q.strip().lower()
        conditions.append(
            or_(
                func.lower(func.coalesce(AuditEvent.details, "")).contains(needle, autoescape=True),
                func.lower(AuditEvent.action).contains(needle, autoescape=True),
                AuditEvent.target_id == q.strip(),
            )
        )
    events = list(
        (
            await db.scalars(
                select(AuditEvent)
                .where(*conditions)
                .order_by(AuditEvent.created_at.desc(), AuditEvent.id)
                .offset(offset)
                .limit(limit)
            )
        ).all()
    )
    total = await db.scalar(select(func.count()).select_from(AuditEvent).where(*conditions)) or 0

    user_ids = {event.actor_user_id for event in events if event.actor_user_id}
    user_ids |= {event.target_id for event in events if event.target_type == "user"}
    users: dict[str, User] = {}
    if user_ids:
        users = {
            user.id: user
            for user in (await db.scalars(select(User).where(User.id.in_(user_ids)))).all()
        }
    role_ids = {event.target_id for event in events if event.target_type == "role"}
    roles: dict[str, str] = {}
    if role_ids:
        roles = {
            role.id: role.key
            for role in (await db.scalars(select(Role).where(Role.id.in_(role_ids)))).all()
        }
    project_ids = {event.target_id for event in events if event.target_type == "project"}
    projects: dict[str, str] = {}
    if project_ids:
        projects = {
            project.id: project.slug
            for project in (
                await db.scalars(select(Project).where(Project.id.in_(project_ids)))
            ).all()
        }

    def label(event: AuditEvent) -> str | None:
        if event.target_type == "user" and event.target_id in users:
            return "@" + users[event.target_id].username
        if event.target_type == "role":
            return roles.get(event.target_id)
        if event.target_type == "project":
            return projects.get(event.target_id)
        if event.target_type == "oauth_provider":
            return event.target_id
        return None

    def actor_of(event: AuditEvent) -> AuditActorResponse | None:
        person = users.get(event.actor_user_id or "")
        if person is None:
            return None
        return AuditActorResponse(
            id=person.id,
            username=person.username,
            display_name=person.display_name,
            avatar_url=person.avatar_url,
        )

    actions = sorted((await db.scalars(select(AuditEvent.action).distinct())).all())
    return AuditEventPage(
        items=[
            AuditEventResponse(
                id=event.id,
                actor_user_id=event.actor_user_id,
                actor=actor_of(event),
                action=event.action,
                target_type=event.target_type,
                target_id=event.target_id,
                target_label=label(event),
                details=event.details,
                created_at=event.created_at,
            )
            for event in events
        ],
        total=total,
        limit=limit,
        offset=offset,
        actions=actions,
    )
