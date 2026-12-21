from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints import (
    admin,
    admin_projects,
    admin_user_reports,
    auth,
    project_community,
    project_transfers,
    projects,
    public,
    teams,
    users,
)
from app.core.deps import get_db
from app.schemas.health import HealthResponse

router = APIRouter()


@router.get("/health/live", response_model=HealthResponse, tags=["health"])
def live_health() -> HealthResponse:
    return HealthResponse(status="ok")


@router.get("/health/ready", response_model=HealthResponse, tags=["health"])
async def ready_health(db: AsyncSession = Depends(get_db)) -> HealthResponse:
    await db.execute(text("SELECT 1"))
    return HealthResponse(status="ok")


router.include_router(auth.router)
router.include_router(users.router)
router.include_router(public.router)
# Before ``projects``: its catch-all ``GET /projects/{slug}`` would shadow ``/projects/pins``.
router.include_router(project_community.router)
router.include_router(project_transfers.router)
router.include_router(teams.router)
router.include_router(projects.router)
router.include_router(admin.router)
router.include_router(admin_projects.router)
router.include_router(admin_user_reports.router)
