"""Project ownership offers, between users and without a moderator.

The owner offers the project to someone; nothing changes until that person accepts. The owner
can withdraw the offer, the recipient can decline it, and it lapses after ``TRANSFER_DAYS``.
On acceptance the recipient becomes the owner and the previous owner stays on as a maintainer
(they can leave afterwards). Moderators keep their direct path in ``admin_projects.py``.

  GET    /project-transfers                 your open offers: incoming and outgoing
  POST   /projects/{id}/transfer            offer ownership (owner; confirms identity)
  DELETE /projects/{id}/transfer            withdraw the offer (owner)
  POST   /project-transfers/{id}/accept     become the owner (recipient)
  POST   /project-transfers/{id}/decline    turn it down (recipient)
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, get_db, require_csrf, require_sudo
from app.db.models import (
    TRANSFER_DAYS,
    AuditEvent,
    Project,
    ProjectMember,
    ProjectTransfer,
    User,
)
from app.schemas.project import (
    ProjectDetailResponse,
    ProjectTransferInbox,
    ProjectTransferRequest,
)
from app.services import inbox, invitations, notifications
from app.services.project_service import (
    MAX_OWNED_PROJECTS,
    Viewer,
    can_moderate,
    collection_keys,
    load_project,
    member_role,
    to_detail,
    transfer_open,
    transfer_response,
)

router = APIRouter(tags=["projects"])
mutation = [Depends(require_csrf)]


def _audit(db: AsyncSession, actor_id: str, action: str, project: Project, details: str) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor_id,
            action=action,
            target_type="project",
            target_id=project.id,
            details=details[:2000],
        )
    )


async def _detail(db: AsyncSession, project_id: str, viewer: Viewer) -> ProjectDetailResponse:
    return to_detail(
        await load_project(db, project_id), viewer, await collection_keys(db, project_id)
    )


def _ensure_project_owner(project: Project, viewer: Viewer) -> None:
    # The owner themself, not a team admin or moderator: it is their project to give away.
    if member_role(project, viewer) != "owner":
        raise HTTPException(status_code=403, detail="Only the project's owner can transfer it")


async def _recipient_transfer(
    db: AsyncSession, transfer_id: str, viewer: Viewer
) -> ProjectTransfer:
    transfer = await db.scalar(
        select(ProjectTransfer)
        .where(ProjectTransfer.id == transfer_id)
        .execution_options(populate_existing=True)
    )
    if transfer is None or transfer.to_user_id != viewer.id:
        raise HTTPException(status_code=404, detail="Offer not found")
    return transfer


async def _tell_owner(
    db: AsyncSession, transfer: ProjectTransfer, project: Project, *, accepted: bool
) -> None:
    if transfer.from_user is None:
        return
    verb = "accepted" if accepted else "declined"
    inbox.add(
        db,
        transfer.from_user,
        "transfer",
        f"{transfer.to_user.display_name} {verb} {project.title}",
        body="They own it now, and you stay on as a maintainer." if accepted else None,
        url=notifications.projects_url(),
        image_url=project.icon_url,
        project_id=project.id,
    )
    await notifications.activity(
        db,
        transfer.from_user,
        "project_transfer_answered",
        recipient=transfer.to_user.display_name,
        project=project.title,
        accepted=accepted,
        url=notifications.projects_url(),
    )


@router.get("/project-transfers", response_model=ProjectTransferInbox)
async def list_transfers(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectTransferInbox:
    rows = (
        await db.scalars(
            select(ProjectTransfer)
            .where(
                (ProjectTransfer.to_user_id == user.id) | (ProjectTransfer.from_user_id == user.id)
            )
            .order_by(ProjectTransfer.created_at.desc())
        )
    ).unique()
    now = datetime.now(UTC)
    inbox = ProjectTransferInbox()
    for transfer in rows:
        if not transfer_open(transfer, now):
            continue
        target = inbox.incoming if transfer.to_user_id == user.id else inbox.outgoing
        target.append(transfer_response(transfer))
    return inbox


@router.post(
    "/projects/{project_id}/transfer",
    response_model=ProjectDetailResponse,
    dependencies=[*mutation, Depends(require_sudo)],
)
async def offer_transfer(
    project_id: str,
    payload: ProjectTransferRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    _ensure_project_owner(project, viewer)
    recipient = await db.scalar(
        select(User).where(User.username == payload.username.lower().lstrip("@"))
    )
    if recipient is None or not recipient.is_active:
        raise HTTPException(status_code=404, detail="No active account has that username")
    if recipient.id == viewer.id:
        raise HTTPException(status_code=409, detail="You already own this project")
    await invitations.ensure_can_ask(db, user, recipient)
    # One open offer per project: a new one replaces the old.
    if project.transfer is not None:
        await db.delete(project.transfer)
        await db.flush()
    db.add(
        ProjectTransfer(
            project_id=project.id,
            from_user_id=viewer.id,
            to_user_id=recipient.id,
            message=payload.message,
            expires_at=datetime.now(UTC) + timedelta(days=TRANSFER_DAYS),
        )
    )
    _audit(db, viewer.id, "project.transfer_offered", project, f"Offered to @{recipient.username}")
    from_name = await notifications.name_of(db, viewer.id)
    inbox.add(
        db,
        recipient,
        "transfer",
        f"{from_name} offered you {project.title}",
        body=payload.message,
        url=notifications.projects_url(),
        image_url=project.icon_url,
        project_id=project.id,
    )
    await invitations.email(
        db,
        recipient,
        "project_transfer_offered",
        from_name=from_name,
        project=project.title,
        message=payload.message,
        days=TRANSFER_DAYS,
        url=notifications.projects_url(),
    )
    await db.commit()
    return await _detail(db, project.id, viewer)


@router.delete(
    "/projects/{project_id}/transfer", response_model=ProjectDetailResponse, dependencies=mutation
)
async def withdraw_transfer(
    project_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    _ensure_project_owner(project, viewer)
    transfer = project.transfer
    if transfer is None:
        raise HTTPException(status_code=404, detail="There is no open offer")
    recipient = transfer.to_user.username if transfer.to_user else "someone"
    await db.delete(transfer)
    _audit(db, viewer.id, "project.transfer_withdrawn", project, f"Withdrew offer to @{recipient}")
    await db.commit()
    return await _detail(db, project.id, viewer)


@router.post(
    "/project-transfers/{transfer_id}/accept",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def accept_transfer(
    transfer_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    transfer = await _recipient_transfer(db, transfer_id, viewer)
    if not transfer_open(transfer):
        await db.delete(transfer)
        await db.commit()
        raise HTTPException(status_code=410, detail="This offer has expired")
    project = await load_project(db, transfer.project_id)
    owner = next((m for m in project.members if m.role == "owner"), None)
    if owner is None or owner.user_id != transfer.from_user_id:
        # The project changed hands some other way since the offer was made.
        await db.delete(transfer)
        await db.commit()
        raise HTTPException(status_code=409, detail="This offer is no longer valid")
    if not can_moderate(viewer):
        owned = await db.scalar(
            select(func.count())
            .select_from(ProjectMember)
            .where(ProjectMember.user_id == viewer.id, ProjectMember.role == "owner")
        )
        if (owned or 0) >= MAX_OWNED_PROJECTS:
            raise HTTPException(
                status_code=409,
                detail=f"You can own up to {MAX_OWNED_PROJECTS} projects. Delete one first.",
            )
    previous = owner.user.username if owner.user else "someone"
    owner.role = "maintainer"
    existing = next((m for m in project.members if m.user_id == viewer.id), None)
    if existing is None:
        project.members.append(ProjectMember(user_id=viewer.id, role="owner"))
    else:
        existing.role = "owner"
    await db.delete(transfer)
    _audit(
        db,
        viewer.id,
        "project.owner_transferred",
        project,
        f"Owner: @{previous} -> @{transfer.to_user.username} (accepted offer)",
    )
    await _tell_owner(db, transfer, project, accepted=True)
    await db.commit()
    return await _detail(db, project.id, viewer)


@router.post("/project-transfers/{transfer_id}/decline", status_code=204, dependencies=mutation)
async def decline_transfer(
    transfer_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    viewer = Viewer.of(user)
    assert viewer is not None
    transfer = await _recipient_transfer(db, transfer_id, viewer)
    project = transfer.project
    await db.delete(transfer)
    _audit(
        db,
        viewer.id,
        "project.transfer_declined",
        project,
        f"@{transfer.to_user.username} declined the offer",
    )
    await _tell_owner(db, transfer, project, accepted=False)
    await db.commit()
