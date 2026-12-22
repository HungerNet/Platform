"""What was sent: the outbox, suppressed addresses, templates, and writing to people."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin.common import SENSITIVE, audit
from app.api.v1.endpoints.admin.email import _client, _transport, cloudflare_error
from app.core.config import APPLICATIONS
from app.core.deps import get_current_user, get_db, require_csrf, require_permission
from app.db.models import (
    EMAIL_CATEGORIES,
    MESSAGE_STATUSES,
    EmailMessage,
    EmailSender,
    EmailSuppression,
    User,
)
from app.schemas.email import (
    CloudflareSuppression,
    CloudflareSuppressionPage,
    ComposeRequest,
    ComposeResult,
    EmailMessagePage,
    EmailMessageResponse,
    EmailPreview,
    EmailTemplateResponse,
    SuppressionResponse,
    SuppressionWrite,
    normalize_address,
)
from app.services.email import queue_email, verified_address
from app.services.email.cloudflare import CloudflareAPIError
from app.services.email.templates import TEMPLATES, account_link, render_template

router = APIRouter(prefix="/email")

READ = Depends(require_permission("admin.email.read"))
MANAGE = Depends(require_permission("admin.email.manage"))
SEND = Depends(require_permission("admin.email.send"))


# Messages ------------------------------------------------------------------------------------


@router.get("/messages", response_model=EmailMessagePage, dependencies=[READ])
async def list_messages(
    status: str | None = Query(default=None, pattern=f"^({'|'.join(MESSAGE_STATUSES)})$"),
    category: str | None = Query(default=None, pattern=f"^({'|'.join(EMAIL_CATEGORIES)})$"),
    q: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100_000),
    db: AsyncSession = Depends(get_db),
) -> EmailMessagePage:
    conditions: list[ColumnElement[bool]] = []
    if status:
        conditions.append(EmailMessage.status == status)
    if category:
        conditions.append(EmailMessage.category == category)
    if q and q.strip():
        needle = q.strip().lower()
        conditions.append(
            EmailMessage.to_address.contains(needle, autoescape=True)
            | func.lower(EmailMessage.subject).contains(needle, autoescape=True)
        )
    rows = await db.scalars(
        select(EmailMessage)
        .where(*conditions)
        .order_by(EmailMessage.created_at.desc(), EmailMessage.id)
        .offset(offset)
        .limit(limit)
    )
    total = await db.scalar(select(func.count()).select_from(EmailMessage).where(*conditions))
    return EmailMessagePage(
        items=[EmailMessageResponse.model_validate(row) for row in rows],
        total=total or 0,
        limit=limit,
        offset=offset,
    )


async def _message(db: AsyncSession, message_id: str) -> EmailMessage:
    row = await db.get(EmailMessage, message_id, populate_existing=True)
    if row is None:
        raise HTTPException(status_code=404, detail="Message not found")
    return row


@router.get("/messages/{message_id}", response_model=EmailMessageResponse, dependencies=[READ])
async def get_message(message_id: str, db: AsyncSession = Depends(get_db)) -> EmailMessage:
    return await _message(db, message_id)


@router.post(
    "/messages/{message_id}/retry",
    response_model=EmailMessageResponse,
    dependencies=[Depends(require_csrf), MANAGE],
)
async def retry_message(message_id: str, db: AsyncSession = Depends(get_db)) -> EmailMessage:
    """Try a failed message again now, or a waiting one before its next turn."""
    row = await _message(db, message_id)
    if row.status not in ("failed", "queued") or not row.payload:
        raise HTTPException(status_code=409, detail="Only failed or waiting mail can be retried")
    row.status = "queued"
    row.attempts = 0
    row.next_attempt_at = datetime.now(UTC)
    await db.commit()
    return row


@router.post(
    "/messages/{message_id}/cancel",
    response_model=EmailMessageResponse,
    dependencies=[Depends(require_csrf), MANAGE],
)
async def cancel_message(message_id: str, db: AsyncSession = Depends(get_db)) -> EmailMessage:
    row = await _message(db, message_id)
    if row.status != "queued":
        raise HTTPException(status_code=409, detail="Only waiting messages can be cancelled")
    row.status = "cancelled"
    row.payload = None
    await db.commit()
    return row


# Suppressed addresses ------------------------------------------------------------------------


@router.get("/suppressions", response_model=list[SuppressionResponse], dependencies=[READ])
async def list_suppressions(
    q: str | None = Query(default=None, max_length=120), db: AsyncSession = Depends(get_db)
) -> list[EmailSuppression]:
    query = select(EmailSuppression).order_by(EmailSuppression.created_at.desc()).limit(500)
    if q and q.strip():
        query = query.where(EmailSuppression.address.contains(q.strip().lower(), autoescape=True))
    return list(await db.scalars(query))


@router.post(
    "/suppressions",
    response_model=SuppressionResponse,
    status_code=201,
    dependencies=[Depends(require_csrf), MANAGE],
)
async def add_suppression(
    payload: SuppressionWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EmailSuppression:
    """Never send to this address (security emails included)."""
    row = EmailSuppression(address=payload.address, note=payload.note, created_by=actor.id)
    db.add(row)
    try:
        await db.flush()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(status_code=409, detail="That address is already listed") from error
    audit(db, actor, "email.address_suppressed", "email_suppression", row.id, None)
    await db.commit()
    return row


@router.delete(
    "/suppressions/{suppression_id}",
    status_code=204,
    dependencies=[Depends(require_csrf), MANAGE],
)
async def remove_suppression(
    suppression_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    row = await db.get(EmailSuppression, suppression_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Address not found")
    audit(db, actor, "email.address_unsuppressed", "email_suppression", row.id, None)
    await db.delete(row)
    await db.commit()


@router.get(
    "/transports/{transport_id}/suppressions",
    response_model=CloudflareSuppressionPage,
    dependencies=[READ],
)
async def list_cloudflare_suppressions(
    transport_id: str,
    cursor: str | None = Query(default=None, max_length=512),
    q: str | None = Query(default=None, max_length=120),
    db: AsyncSession = Depends(get_db),
) -> CloudflareSuppressionPage:
    """Addresses Cloudflare won't deliver to (bounces, complaints)."""
    client = _client(await _transport(db, transport_id))
    try:
        rows, next_cursor = await client.suppressions(cursor=cursor, search=q)
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error
    return CloudflareSuppressionPage(
        items=[CloudflareSuppression.model_validate(row) for row in rows], next_cursor=next_cursor
    )


@router.delete(
    "/transports/{transport_id}/suppressions/{suppression_id}",
    status_code=204,
    dependencies=[Depends(require_csrf), MANAGE],
)
async def remove_cloudflare_suppression(
    transport_id: str,
    suppression_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    client = _client(await _transport(db, transport_id))
    try:
        await client.delete_suppression(suppression_id)
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error
    audit(db, actor, "email.address_unsuppressed", "email_transport", transport_id, "At Cloudflare")
    await db.commit()


# Templates -----------------------------------------------------------------------------------


@router.get("/templates", response_model=list[EmailTemplateResponse], dependencies=[READ])
async def list_templates() -> list[EmailTemplateResponse]:
    return [
        EmailTemplateResponse(
            key=template.key, category=template.category, description=template.description
        )
        for template in TEMPLATES.values()
    ]


@router.get("/templates/{key}/preview", response_model=EmailPreview, dependencies=[READ])
async def preview_template(
    key: str, app: str | None = Query(default=None, max_length=32)
) -> EmailPreview:
    template = TEMPLATES.get(key)
    if template is None:
        raise HTTPException(status_code=404, detail="Template not found")
    optional = template.category in ("sign_in", "activity")
    rendered = render_template(
        key,
        template.sample,
        app_id=app if app in APPLICATIONS else None,
        unsubscribe_url=account_link("unsubscribe#token=sample") if optional else None,
    )
    return EmailPreview(subject=rendered.subject, html=rendered.html, text=rendered.text)


# Writing to people ---------------------------------------------------------------------------


async def _recipient(db: AsyncSession, value: str) -> tuple[str | None, User | None, str | None]:
    """(address, account, problem) for a username or an email address."""
    value = value.strip()
    if "@" in value.lstrip("@"):
        try:
            address = normalize_address(value)
        except ValueError as error:
            return None, None, str(error)
        user = await db.scalar(select(User).where(func.lower(User.email) == address))
        return address, user if verified_address(user) == address else None, None
    user = await db.scalar(select(User).where(User.username == value.lstrip("@").lower()))
    if user is None:
        return None, None, "No account has that username"
    verified = verified_address(user)
    if verified is None:
        return None, None, "They haven't confirmed an email address"
    return verified, user, None


@router.post(
    "/compose/preview", response_model=EmailPreview, dependencies=[Depends(require_csrf), SEND]
)
async def preview_message(
    payload: ComposeRequest, actor: User = Depends(get_current_user)
) -> EmailPreview:
    rendered = render_template(
        "admin_message",
        {"subject": payload.subject, "body": payload.body, "sender": actor.display_name},
        app_id=payload.app_id if payload.app_id in APPLICATIONS else None,
    )
    return EmailPreview(subject=rendered.subject, html=rendered.html, text=rendered.text)


@router.post(
    "/compose",
    response_model=list[ComposeResult],
    status_code=202,
    dependencies=[*SENSITIVE, SEND],
)
async def send_message(
    payload: ComposeRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ComposeResult]:
    """Write to up to 50 people. Each gets their own copy and can't see the others."""
    if payload.app_id and payload.app_id not in APPLICATIONS:
        raise HTTPException(status_code=422, detail="Unknown app")
    if payload.sender_id:
        sender = await db.get(EmailSender, payload.sender_id)
        if sender is None or not sender.enabled:
            raise HTTPException(status_code=422, detail="That sender isn't available")
    results: list[ComposeResult] = []
    seen: set[str] = set()
    for entry in payload.to:
        address, user, problem = await _recipient(db, entry)
        if address is None:
            results.append(ComposeResult(to=entry, queued=False, problem=problem))
            continue
        if address in seen:
            continue
        seen.add(address)
        message = await queue_email(
            db,
            template="admin_message",
            to=address,
            user=user,
            sender_id=payload.sender_id,
            app_id=payload.app_id,
            context={
                "name": user.display_name if user else None,
                "subject": payload.subject,
                "body": payload.body,
                "sender": actor.display_name,
            },
        )
        queued = message is not None and message.status == "queued"
        problem = None if queued else (message.last_error if message else "Email isn't set up")
        results.append(ComposeResult(to=entry, queued=queued, problem=problem))
    count = sum(result.queued for result in results)
    audit(
        db, actor, "email.message_sent", "email", "compose", f"{payload.subject!r} to {count}"[:500]
    )
    await db.commit()
    return results
