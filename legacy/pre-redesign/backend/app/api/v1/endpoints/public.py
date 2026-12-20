from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.deps import get_db
from app.db.models import User
from app.schemas.public import PublicProfileResponse, PublicRoleResponse
from app.schemas.user import ProfileGradient
from app.services.permission_service import role_identifier
from app.services.presence_service import presence_for

router = APIRouter(prefix="/public", tags=["public"])


@router.get("/users/{username}", response_model=PublicProfileResponse)
async def public_profile(
    username: str, db: AsyncSession = Depends(get_db)
) -> PublicProfileResponse:
    user = await db.scalar(
        select(User)
        .where(func.lower(User.username) == username.lower())
        .options(selectinload(User.roles))
    )
    if user is None or not user.is_active or user.profile_visibility != "public":
        raise HTTPException(status_code=404, detail="Profile not found")
    presence = await presence_for(db, user)
    gradient = (
        ProfileGradient(start=user.profile_gradient_start, end=user.profile_gradient_end)
        if user.profile_gradient_start and user.profile_gradient_end
        else None
    )
    return PublicProfileResponse(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        bio=user.bio,
        background_url=user.profile_background_url,
        background_gradient=None if user.profile_background_url else gradient,
        presence=presence,
        custom_status=user.custom_status if presence != "offline" else None,
        roles=[
            PublicRoleResponse(id=role_identifier(role), name=role.name, color=role.color)
            for role in user.roles
        ],
    )
