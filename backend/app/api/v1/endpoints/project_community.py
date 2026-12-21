"""Project extras: stars, profile pins, gallery, releases, reports, live stats and teams.

Public
  GET  /projects/{slug}/releases          changelog of a public project (newest first)
  GET  /projects/{slug}/stats             cached GitHub / Modrinth numbers (refreshed hourly)

Signed in
  GET  /projects/pins                     ids you pinned to your profile (in order)
  PUT  /projects/pins                     replace them (up to 6 projects you own or maintain)
  GET|PUT|DELETE /projects/{id}/star      your star on a public project
  POST /projects/{id}/reports             report a public project to moderators

Editors (owner, maintainer, team member, moderator)
  GET    /projects/{id}/releases/all      every release, for the editor
  POST   /projects/{id}/releases          · PUT|DELETE /projects/{id}/releases/{release_id}
  POST   /projects/{id}/images            upload a screenshot (raw image body, ?caption=)
  PATCH  /projects/{id}/images/{image_id} caption · DELETE removes
  PUT    /projects/{id}/images/order      reorder

Owners (project owner, team owner/admin, moderator)
  POST   /projects/{id}/team              move into a team you administer, or out (null)
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, get_db, require_csrf
from app.db.models import (
    AuditEvent,
    Project,
    ProjectImage,
    ProjectPin,
    ProjectRelease,
    ProjectReport,
    ProjectStar,
    Team,
    User,
)
from app.schemas.project import (
    IdOrderRequest,
    ImageCaptionRequest,
    PinsRequest,
    ProjectDetailResponse,
    ProjectStatsResponse,
    ProjectTeamRequest,
    ReleaseResponse,
    ReleaseWriteRequest,
    ReportRequest,
    SourceStats,
    StarResponse,
)
from app.services.media_service import delete_image, read_upload, write_image
from app.services.project_service import (
    Viewer,
    can_moderate,
    collection_keys,
    effective_role,
    ensure_can_edit,
    ensure_owner,
    is_public,
    load_project,
    to_detail,
)
from app.services.project_stats import refresh_stats

router = APIRouter(tags=["projects"])
mutation = [Depends(require_csrf)]

MAX_PINS = 6
MAX_IMAGES = 24
MAX_RELEASES = 500
# Reports one account may file per day, to keep the moderation queue usable.
MAX_REPORTS_PER_DAY = 10


def _audit(db: AsyncSession, actor: Viewer, action: str, project: Project, details: str) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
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


async def _public_project(db: AsyncSession, slug_or_id: str) -> Project:
    project = await load_project(db, slug_or_id)
    if not is_public(project):
        raise HTTPException(status_code=404, detail="Project not found")
    return project


# Pins -------------------------------------------------------------------------------------


@router.get("/projects/pins", response_model=list[str])
async def my_pins(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[str]:
    rows = await db.scalars(
        select(ProjectPin.project_id)
        .where(ProjectPin.user_id == user.id)
        .order_by(ProjectPin.position)
    )
    return list(rows.all())


@router.put("/projects/pins", response_model=list[str], dependencies=mutation)
async def set_pins(
    payload: PinsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[str]:
    viewer = Viewer.of(user)
    assert viewer is not None
    ordered = list(dict.fromkeys(payload.project_ids))
    if len(ordered) > MAX_PINS:
        raise HTTPException(status_code=422, detail=f"Pin up to {MAX_PINS} projects")
    for project_id in ordered:
        project = await load_project(db, project_id)
        if effective_role(project, viewer) in (None, "moderator"):
            raise HTTPException(status_code=403, detail="Pin projects you own or maintain")
    await db.execute(delete(ProjectPin).where(ProjectPin.user_id == viewer.id))
    for position, project_id in enumerate(ordered):
        db.add(ProjectPin(user_id=viewer.id, project_id=project_id, position=position))
    await db.commit()
    return ordered


# Stars ------------------------------------------------------------------------------------


async def _star_state(db: AsyncSession, project_id: str, user_id: str) -> StarResponse:
    starred = await db.get(ProjectStar, (user_id, project_id)) is not None
    count = await db.scalar(select(Project.star_count).where(Project.id == project_id))
    return StarResponse(starred=starred, star_count=count or 0)


async def _recount_stars(db: AsyncSession, project_id: str) -> None:
    count = await db.scalar(
        select(func.count()).select_from(ProjectStar).where(ProjectStar.project_id == project_id)
    )
    # Stars are not content: leave ``updated_at`` alone.
    await db.execute(
        update(Project)
        .where(Project.id == project_id)
        .values(star_count=count or 0, updated_at=Project.updated_at)
        .execution_options(synchronize_session=False)
    )


@router.get("/projects/{project_id}/star", response_model=StarResponse)
async def get_star(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> StarResponse:
    project = await _public_project(db, project_id)
    return await _star_state(db, project.id, user.id)


@router.put("/projects/{project_id}/star", response_model=StarResponse, dependencies=mutation)
async def add_star(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> StarResponse:
    project = await _public_project(db, project_id)
    if await db.get(ProjectStar, (user.id, project.id)) is None:
        db.add(ProjectStar(user_id=user.id, project_id=project.id))
        await db.flush()
        await _recount_stars(db, project.id)
        await db.commit()
    return await _star_state(db, project.id, user.id)


@router.delete("/projects/{project_id}/star", response_model=StarResponse, dependencies=mutation)
async def remove_star(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> StarResponse:
    project = await load_project(db, project_id)
    star = await db.get(ProjectStar, (user.id, project.id))
    if star is not None:
        await db.delete(star)
        await db.flush()
        await _recount_stars(db, project.id)
        await db.commit()
    return await _star_state(db, project.id, user.id)


# Releases ---------------------------------------------------------------------------------


def _release(release: ProjectRelease) -> ReleaseResponse:
    return ReleaseResponse(
        id=release.id,
        version=release.version,
        title=release.title,
        notes=release.notes,
        channel=release.channel,
        download_url=release.download_url,
        published_at=release.published_at,
        updated_at=release.updated_at,
    )


async def _releases(db: AsyncSession, project_id: str) -> list[ReleaseResponse]:
    rows = await db.scalars(
        select(ProjectRelease)
        .where(ProjectRelease.project_id == project_id)
        .order_by(ProjectRelease.published_at.desc(), ProjectRelease.created_at.desc())
    )
    return [_release(release) for release in rows.all()]


@router.get("/projects/{slug}/releases", response_model=list[ReleaseResponse])
async def public_releases(slug: str, db: AsyncSession = Depends(get_db)) -> list[ReleaseResponse]:
    project = await _public_project(db, slug)
    return await _releases(db, project.id)


@router.get("/projects/{project_id}/releases/all", response_model=list[ReleaseResponse])
async def editor_releases(
    project_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[ReleaseResponse]:
    viewer = Viewer.of(user)
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)  # type: ignore[arg-type]
    return await _releases(db, project.id)


async def _release_of(db: AsyncSession, project: Project, release_id: str) -> ProjectRelease:
    release = await db.get(ProjectRelease, release_id)
    if release is None or release.project_id != project.id:
        raise HTTPException(status_code=404, detail="Release not found")
    return release


@router.post(
    "/projects/{project_id}/releases",
    response_model=ReleaseResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_release(
    project_id: str,
    payload: ReleaseWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    count = await db.scalar(
        select(func.count())
        .select_from(ProjectRelease)
        .where(ProjectRelease.project_id == project.id)
    )
    if (count or 0) >= MAX_RELEASES:
        raise HTTPException(status_code=409, detail="This project has too many releases")
    release = ProjectRelease(
        project_id=project.id,
        version=payload.version,
        title=payload.title,
        notes=payload.notes,
        channel=payload.channel,
        download_url=payload.download_url,
        author_id=viewer.id,
        published_at=payload.published_at or datetime.now(UTC),
    )
    db.add(release)
    _audit(db, viewer, "project.release_created", project, f"Released {payload.version}")
    await db.commit()
    await db.refresh(release)
    return _release(release)


@router.put(
    "/projects/{project_id}/releases/{release_id}",
    response_model=ReleaseResponse,
    dependencies=mutation,
)
async def update_release(
    project_id: str,
    release_id: str,
    payload: ReleaseWriteRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    release = await _release_of(db, project, release_id)
    release.version = payload.version
    release.title = payload.title
    release.notes = payload.notes
    release.channel = payload.channel
    release.download_url = payload.download_url
    if payload.published_at is not None:
        release.published_at = payload.published_at
    await db.commit()
    await db.refresh(release)
    return _release(release)


@router.delete(
    "/projects/{project_id}/releases/{release_id}", status_code=204, dependencies=mutation
)
async def delete_release(
    project_id: str,
    release_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    release = await _release_of(db, project, release_id)
    _audit(db, viewer, "project.release_deleted", project, f"Deleted release {release.version}")
    await db.delete(release)
    await db.commit()


# Gallery ----------------------------------------------------------------------------------


@router.post(
    "/projects/{project_id}/images",
    response_model=ProjectDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def upload_image(
    project_id: str,
    request: Request,
    caption: Annotated[str | None, Query(max_length=200)] = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    if len(project.images) >= MAX_IMAGES:
        raise HTTPException(status_code=409, detail=f"A gallery holds up to {MAX_IMAGES} images")
    content, extension = await read_upload(request.stream(), "projects")
    _, url = write_image(content, extension, "projects")
    position = max((image.position for image in project.images), default=-1) + 1
    db.add(
        ProjectImage(
            project_id=project.id,
            url=url,
            caption=(caption or "").strip() or None,
            position=position,
        )
    )
    _audit(db, viewer, "project.image_added", project, "Added a gallery image")
    await db.commit()
    return await _detail(db, project.id, viewer)


async def _image_of(project: Project, image_id: str) -> ProjectImage:
    image = next((item for item in project.images if item.id == image_id), None)
    if image is None:
        raise HTTPException(status_code=404, detail="Image not found")
    return image


@router.put(
    "/projects/{project_id}/images/order",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def order_images(
    project_id: str,
    payload: IdOrderRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    ids = list(dict.fromkeys(payload.ids))
    current = {image.id: image for image in project.images}
    if set(ids) != set(current):
        raise HTTPException(status_code=422, detail="List every gallery image exactly once")
    for position, image_id in enumerate(ids):
        current[image_id].position = position
    await db.commit()
    return await _detail(db, project.id, viewer)


@router.patch(
    "/projects/{project_id}/images/{image_id}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def caption_image(
    project_id: str,
    image_id: str,
    payload: ImageCaptionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    (await _image_of(project, image_id)).caption = payload.caption
    await db.commit()
    return await _detail(db, project.id, viewer)


@router.delete(
    "/projects/{project_id}/images/{image_id}",
    response_model=ProjectDetailResponse,
    dependencies=mutation,
)
async def delete_gallery_image(
    project_id: str,
    image_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_can_edit(project, viewer)
    image = await _image_of(project, image_id)
    url = image.url
    project.images.remove(image)
    await db.commit()
    delete_image(url, "projects")
    return await _detail(db, project.id, viewer)


# Reports ----------------------------------------------------------------------------------


@router.post("/projects/{project_id}/reports", status_code=204, dependencies=mutation)
async def report_project(
    project_id: str,
    payload: ReportRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    viewer = Viewer.of(user)  # snapshot before loading: the load refreshes member rows
    project = await _public_project(db, project_id)
    if effective_role(project, viewer) not in (None, "moderator"):
        raise HTTPException(status_code=422, detail="You can't report your own project")
    existing = await db.scalar(
        select(ProjectReport.id).where(
            ProjectReport.project_id == project.id,
            ProjectReport.reporter_id == user.id,
            ProjectReport.status == "open",
        )
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="You've already reported this project")
    since = datetime.now(UTC) - timedelta(days=1)
    recent = await db.scalar(
        select(func.count())
        .select_from(ProjectReport)
        .where(ProjectReport.reporter_id == user.id, ProjectReport.created_at >= since)
    )
    if (recent or 0) >= MAX_REPORTS_PER_DAY:
        raise HTTPException(status_code=429, detail="You've sent a lot of reports today")
    db.add(
        ProjectReport(
            project_id=project.id,
            reporter_id=user.id,
            reason=payload.reason,
            details=payload.details,
            status="open",
        )
    )
    await db.commit()


# Live stats -------------------------------------------------------------------------------


@router.get("/projects/{slug}/stats", response_model=ProjectStatsResponse)
async def project_stats(slug: str, db: AsyncSession = Depends(get_db)) -> ProjectStatsResponse:
    project = await _public_project(db, slug)
    if await refresh_stats(db, project):
        await db.commit()
    stats = project.stats or {}
    return ProjectStatsResponse(
        github=SourceStats(**stats["github"]) if stats.get("github") else None,
        modrinth=SourceStats(**stats["modrinth"]) if stats.get("modrinth") else None,
        fetched_at=project.stats_fetched_at,
    )


# Teams ------------------------------------------------------------------------------------


@router.post(
    "/projects/{project_id}/team", response_model=ProjectDetailResponse, dependencies=mutation
)
async def set_project_team(
    project_id: str,
    payload: ProjectTeamRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProjectDetailResponse:
    viewer = Viewer.of(user)
    assert viewer is not None
    project = await load_project(db, project_id)
    ensure_owner(project, viewer)
    if payload.team:
        team = await db.scalar(select(Team).where(Team.slug == payload.team.lower()))
        if team is None:
            raise HTTPException(status_code=404, detail="Team not found")
        role = next((m.role for m in team.members if m.user_id == viewer.id), None)
        if role not in ("owner", "admin") and not can_moderate(viewer):
            raise HTTPException(
                status_code=403, detail="Only team owners and admins can add projects"
            )
        project.team_id = team.id
        details = f"Moved to team {team.slug}"
    else:
        # Leaving a team needs a person who can still own it.
        if not any(m.role == "owner" for m in project.members):
            raise HTTPException(status_code=409, detail="The project needs an owner first")
        project.team_id = None
        details = "Removed from its team"
    _audit(db, viewer, "project.team_changed", project, details)
    await db.commit()
    return await _detail(db, project.id, viewer)
