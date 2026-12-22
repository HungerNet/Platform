"""The bell.

GET    /notifications          newest first (?before=<created_at>&limit=), with the unread count
GET    /notifications/unread   just the count, for the badge
POST   /notifications/read     mark some (``ids``) or all of them read
DELETE /notifications/{id}
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user_id, get_db, require_csrf
from app.db.models import Notification
from app.services import inbox

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    kind: str
    title: str
    body: str | None = None
    url: str | None = None
    image_url: str | None = None
    created_at: datetime
    read_at: datetime | None = None


class NotificationPage(BaseModel):
    items: list[NotificationResponse]
    unread: int
    more: bool


class UnreadCount(BaseModel):
    unread: int


class MarkReadRequest(BaseModel):
    # Leave out to mark everything read.
    ids: list[str] | None = Field(default=None, max_length=200)


@router.get("", response_model=NotificationPage)
async def list_notifications(
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    before: datetime | None = None,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> NotificationPage:
    query = select(Notification).where(Notification.user_id == user_id)
    if before is not None:
        query = query.where(Notification.created_at < before)
    rows = list(
        await db.scalars(
            query.order_by(Notification.created_at.desc(), Notification.id).limit(limit + 1)
        )
    )
    return NotificationPage(
        items=[NotificationResponse.model_validate(row) for row in rows[:limit]],
        unread=await inbox.unread_count(db, user_id),
        more=len(rows) > limit,
    )


@router.get("/unread", response_model=UnreadCount)
async def unread(
    user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)
) -> UnreadCount:
    return UnreadCount(unread=await inbox.unread_count(db, user_id))


@router.post("/read", response_model=UnreadCount, dependencies=[Depends(require_csrf)])
async def mark_read(
    payload: MarkReadRequest,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> UnreadCount:
    await inbox.mark_read(db, user_id, payload.ids)
    await db.commit()
    return UnreadCount(unread=await inbox.unread_count(db, user_id))


@router.delete("/{notification_id}", status_code=204, dependencies=[Depends(require_csrf)])
async def remove(
    notification_id: str,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    row = await db.get(Notification, notification_id)
    if row is None or row.user_id != user_id:
        raise HTTPException(status_code=404, detail="Notification not found")
    await db.delete(row)
    await db.commit()
