"""Errors from the API and the sites, and backups."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin.common import SENSITIVE, audit
from app.core.config import settings
from app.core.deps import get_current_user, get_db, require_csrf, require_permission
from app.db.models import ERROR_STATUSES, BackupRun, ErrorEvent, User
from app.db.session import SessionLocal, engine
from app.schemas.operations import (
    BackupOverview,
    BackupRunResponse,
    ErrorDetail,
    ErrorPage,
    ErrorStatusRequest,
    ErrorSummary,
)
from app.services.backup import service as backups

router = APIRouter()

ERRORS = Depends(require_permission("admin.errors.manage"))
BACKUPS = Depends(require_permission("admin.backups.manage"))


# Errors --------------------------------------------------------------------------------------


@router.get("/errors", response_model=ErrorPage, dependencies=[ERRORS])
async def list_errors(
    status: str | None = Query(default="open", pattern=f"^({'|'.join(ERROR_STATUSES)}|all)$"),
    source: str | None = Query(default=None, max_length=48),
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100_000),
    db: AsyncSession = Depends(get_db),
) -> ErrorPage:
    conditions: list[ColumnElement[bool]] = []
    if status and status != "all":
        conditions.append(ErrorEvent.status == status)
    if source:
        conditions.append(ErrorEvent.source == source)
    if q and q.strip():
        needle = q.strip().lower()
        conditions.append(
            func.lower(ErrorEvent.message).contains(needle, autoescape=True)
            | func.lower(ErrorEvent.kind).contains(needle, autoescape=True)
            | func.lower(func.coalesce(ErrorEvent.location, "")).contains(needle, autoescape=True)
        )

    async def count(*where: ColumnElement[bool]) -> int:
        return await db.scalar(select(func.count()).select_from(ErrorEvent).where(*where)) or 0

    rows = await db.scalars(
        select(ErrorEvent)
        .where(*conditions)
        .order_by(ErrorEvent.last_seen_at.desc(), ErrorEvent.id)
        .offset(offset)
        .limit(limit)
    )
    sources = await db.scalars(select(ErrorEvent.source).distinct().order_by(ErrorEvent.source))
    return ErrorPage(
        items=[ErrorSummary.model_validate(row) for row in rows],
        total=await count(*conditions),
        open=await count(ErrorEvent.status == "open"),
        sources=list(sources),
        limit=limit,
        offset=offset,
    )


async def _error(db: AsyncSession, error_id: str) -> ErrorEvent:
    row = await db.get(ErrorEvent, error_id, populate_existing=True)
    if row is None:
        raise HTTPException(status_code=404, detail="Error not found")
    return row


@router.get("/errors/{error_id}", response_model=ErrorDetail, dependencies=[ERRORS])
async def get_error(error_id: str, db: AsyncSession = Depends(get_db)) -> ErrorEvent:
    return await _error(db, error_id)


@router.put(
    "/errors/{error_id}/status",
    response_model=ErrorDetail,
    dependencies=[Depends(require_csrf), ERRORS],
)
async def set_error_status(
    error_id: str,
    payload: ErrorStatusRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ErrorEvent:
    """Resolve (reopens if it happens again), ignore (never alerts) or reopen."""
    row = await _error(db, error_id)
    if row.status != payload.status:
        row.status = payload.status
        row.resolved_at = datetime.now(UTC) if payload.status == "resolved" else None
        audit(db, actor, f"error.{payload.status}", "error", row.id, f"{row.source}: {row.kind}")
        await db.commit()
    return row


# Backups -------------------------------------------------------------------------------------


def _run_response(run: BackupRun) -> BackupRunResponse:
    values = {name: getattr(run, name) for name in BackupRunResponse.model_fields if name != "rows"}
    return BackupRunResponse(**values, rows=sum((run.tables or {}).values()))


@router.get("/backups", response_model=BackupOverview, dependencies=[BACKUPS])
async def backup_overview(db: AsyncSession = Depends(get_db)) -> BackupOverview:
    """The schedule and recent runs. Files are never served here: they hold everyone's data."""
    runs = await db.scalars(
        select(BackupRun)
        .order_by(BackupRun.started_at.desc())
        .limit(30)
        .execution_options(populate_existing=True)
    )
    last_success = await db.scalar(
        select(func.max(BackupRun.started_at)).where(BackupRun.status == "succeeded")
    )
    return BackupOverview(
        enabled=settings.backup_enabled,
        interval_hours=settings.backup_interval_hours,
        keep_local=settings.backup_keep_local,
        retention_days=settings.backup_retention_days,
        encrypted=backups.encryption_key() is not None,
        bucket=settings.backup_s3_bucket if backups.bucket() is not None else None,
        problem=backups.configuration_problem(),
        last_success_at=last_success,
        runs=[_run_response(run) for run in runs],
    )


@router.post(
    "/backups",
    response_model=BackupRunResponse,
    status_code=202,
    dependencies=[*SENSITIVE, BACKUPS],
)
async def start_backup(
    background: BackgroundTasks,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BackupRunResponse:
    """Back up now, in the background. Follow it with ``GET /admin/backups``."""
    if problem := backups.configuration_problem():
        raise HTTPException(status_code=409, detail=problem)
    run = await backups.start(db, trigger="manual", created_by=actor.id)
    if run is None:
        raise HTTPException(status_code=409, detail="A backup is already running")
    audit(db, actor, "backup.started", "backup", run.id, "Started by hand")
    await db.commit()
    background.add_task(backups.execute, engine, SessionLocal, run.id)
    return _run_response(run)
