"""Unsubscribing from optional email, without signing in.

The signed token in the link names an account and one kind of email, and can do nothing else.
Mail clients use the ``List-Unsubscribe`` header: a one-click ``POST`` (RFC 8058), or opening
the same address, which leads to the page in the account app.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_db
from app.db.models import User
from app.services.email import mask_email, read_unsubscribe_token
from app.services.email.templates import account_link
from app.services.topics import set_email, wants_email

router = APIRouter(prefix="/email", tags=["email"])

TokenParam = Query(min_length=10, max_length=400)


class UnsubscribeResponse(BaseModel):
    category: str
    """The topic (``services/topics.py``)."""
    email: str
    subscribed: bool


async def _account(db: AsyncSession, token: str) -> tuple[User, str]:
    claims = read_unsubscribe_token(token)
    user = await db.get(User, claims[0]) if claims else None
    if claims is None or user is None:
        raise HTTPException(status_code=400, detail="This unsubscribe link isn't valid")
    return user, claims[1]


def _response(user: User, category: str) -> UnsubscribeResponse:
    return UnsubscribeResponse(
        category=category, email=mask_email(user.email), subscribed=wants_email(user, category)
    )


@router.get("/unsubscribe")
async def open_unsubscribe_page(token: str = TokenParam) -> RedirectResponse:
    return RedirectResponse(account_link(f"unsubscribe#token={token}"), status_code=303)


@router.get("/unsubscribe/status", response_model=UnsubscribeResponse)
async def unsubscribe_status(
    token: str = TokenParam, db: AsyncSession = Depends(get_db)
) -> UnsubscribeResponse:
    return _response(*await _account(db, token))


@router.post("/unsubscribe", response_model=UnsubscribeResponse)
async def unsubscribe(
    token: str = TokenParam,
    resubscribe: bool = False,
    db: AsyncSession = Depends(get_db),
) -> UnsubscribeResponse:
    """Turn the link's kind of email off (or, from the page's undo button, back on)."""
    user, category = await _account(db, token)
    set_email(user, {category: resubscribe})
    await db.commit()
    return _response(user, category)
