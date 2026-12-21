"""Profile reports for moderators (``admin.users.update``).

GET  /admin/user-reports?status=open|resolved|dismissed|all&user=<id>
POST /admin/user-reports/{id}          resolve or dismiss, with an optional note
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_db, require_admin_access, require_csrf, require_permission
from app.db.models import AuditEvent, User, UserReport
from app.db.models.project import REPORT_STATUSES
from app.schemas.project import ReportResolveRequest
from app.schemas.public import UserReportResponse
from app.services.profile_service import person

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin_access)])
MODERATE = "admin.users.update"


def _report(report: UserReport) -> UserReportResponse:
    return UserReportResponse(
        id=report.id,
        reason=report.reason,
        details=report.details,
        status=report.status,
        resolution_note=report.resolution_note,
        reporter=report.reporter.username if report.reporter else None,
        created_at=report.created_at,
        resolved_at=report.resolved_at,
        user=person(report.user),
        user_id=report.user_id,
    )


@router.get("/user-reports", response_model=list[UserReportResponse])
async def list_user_reports(
    status_filter: Annotated[str | None, Query(alias="status", max_length=16)] = "open",
    user: Annotated[str | None, Query(max_length=36)] = None,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> list[UserReportResponse]:
    query = select(UserReport).order_by(UserReport.created_at.desc()).limit(500)
    if status_filter and status_filter != "all":
        if status_filter not in REPORT_STATUSES:
            raise HTTPException(status_code=422, detail="Unknown status")
        query = query.where(UserReport.status == status_filter)
    if user:
        query = query.where(UserReport.user_id == user)
    return [_report(report) for report in (await db.scalars(query)).unique().all()]


@router.post(
    "/user-reports/{report_id}",
    response_model=UserReportResponse,
    dependencies=[Depends(require_csrf)],
)
async def resolve_user_report(
    report_id: str,
    payload: ReportResolveRequest,
    actor: User = Depends(require_permission(MODERATE)),
    db: AsyncSession = Depends(get_db),
) -> UserReportResponse:
    actor_id = actor.id
    report = await db.get(UserReport, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found")
    report.status = payload.status
    report.resolution_note = payload.note
    report.resolved_by_id = actor_id
    report.resolved_at = datetime.now(UTC)
    db.add(
        AuditEvent(
            actor_user_id=actor_id,
            action="user.report_" + payload.status,
            target_type="user",
            target_id=report.user_id,
            details=report.reason,
        )
    )
    await db.commit()
    await db.refresh(report)
    return _report(report)
