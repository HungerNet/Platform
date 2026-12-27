from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints import (
    account,
    admin,
    admin_projects,
    admin_user_reports,
    auth,
    email_public,
    hungerapi,
    inbox,
    invitations,
    minecraft,
    project_community,
    project_transfers,
    projects,
    public,
    teams,
    telemetry,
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
router.include_router(account.router)
router.include_router(email_public.router)
router.include_router(telemetry.router)
router.include_router(public.router)
router.include_router(inbox.router)
router.include_router(minecraft.router)
router.include_router(hungerapi.router)
# Before ``projects``: its catch-all ``GET /projects/{slug}`` would shadow ``/projects/pins``.
router.include_router(project_community.router)
router.include_router(project_transfers.router)
router.include_router(teams.router)
router.include_router(invitations.router)
router.include_router(projects.router)
router.include_router(admin.router)
router.include_router(admin_projects.router)
router.include_router(admin_user_reports.router)
