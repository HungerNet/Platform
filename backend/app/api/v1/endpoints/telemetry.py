"""Error reports from the web apps (see ``app/services/error_tracking.py``).

Anyone can post here, so reports are size-limited, rate-limited per address and in total, and
carry no account or address details.
"""

from __future__ import annotations

from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.auth.common import _require_trusted_auth_origin
from app.core.config import APPLICATIONS, settings
from app.core.deps import get_db
from app.services import error_tracking
from app.services.notifications import describe_device

router = APIRouter(prefix="/telemetry", tags=["telemetry"])


class ClientErrorReport(BaseModel):
    app: str = Field(max_length=48)
    kind: str = Field(default="Error", max_length=120)
    message: str = Field(max_length=1000)
    stack: str | None = Field(default=None, max_length=12_000)
    component_stack: str | None = Field(default=None, max_length=6_000)
    path: str | None = Field(default=None, max_length=500)
    """The page it happened on; the query string is dropped."""
    release: str | None = Field(default=None, max_length=64)


def _location(stack: str | None, path: str | None) -> str | None:
    """The first line of the stack that names a file, without the site's address."""
    for line in (stack or "").splitlines():
        if ".js" in line or ".ts" in line:
            cleaned = line.strip().removeprefix("at ")
            for app in APPLICATIONS.values():
                cleaned = cleaned.replace(app.origin, "")
            return cleaned[:255]
    return path


@router.post("/errors", status_code=202)
async def report_client_error(
    payload: ClientErrorReport,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    _require_trusted_auth_origin(request)
    if not (settings.error_tracking_enabled and settings.client_error_reports_enabled):
        return {"accepted": False}
    if payload.app not in APPLICATIONS:
        return {"accepted": False}
    path = urlsplit(payload.path).path if payload.path else None
    row = await error_tracking.record(
        db,
        source=f"web:{payload.app}",
        kind=payload.kind,
        message=payload.message,
        location=_location(payload.stack, path),
        stack="\n".join(part for part in (payload.stack, payload.component_stack) if part) or None,
        context={
            "where": path,
            "browser": describe_device(request.headers.get("user-agent")),
            "release": payload.release,
        },
    )
    return {"accepted": row is not None}
