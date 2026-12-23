"""Email setup: settings, connections (Cloudflare or any SMTP server), sending domains and the
addresses mail comes from. What was sent is in ``outbox.py``.

Stored tokens and passwords are encrypted and never returned.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin.common import SENSITIVE, audit
from app.core.config import APPLICATIONS, settings
from app.core.deps import get_current_user, get_db, require_permission
from app.core.security import decrypt_secret, encrypt_secret
from app.db.models import EmailMessage, EmailSender, EmailTransport, User
from app.schemas.email import (
    CheckStep,
    CloudflareInspectRequest,
    CloudflareInspectResponse,
    ConnectionCheck,
    DnsRecord,
    EmailDay,
    EmailOverview,
    EmailSettingsWrite,
    SenderResponse,
    SenderWrite,
    SendingDomain,
    SendingDomainCreate,
    TestMessageRequest,
    TransportResponse,
    TransportWrite,
)
from app.services.email import connections as email_connections
from app.services.email import email_available, get_settings, queue_email
from app.services.email.cloudflare import CloudflareAPIError, CloudflareClient
from app.services.email.service import worker_status
from app.services.email.transports import SmtpTransport
from app.services.notifications import when

router = APIRouter(prefix="/email")

READ = Depends(require_permission("admin.email.read"))
MANAGE = Depends(require_permission("admin.email.manage"))

CATEGORY_LABELS = {
    "security": "Security: confirmations, resets, codes and account changes",
    "account": "Messages from staff",
    "sign_in": "New sign-in alerts",
    "activity": "Project, team and profile activity",
    "releases": "New releases of watched projects",
    "system": "Alerts for administrators",
    "test": "Test messages",
}
OVERVIEW_DAYS = 14


def cloudflare_error(error: CloudflareAPIError) -> HTTPException:
    return HTTPException(
        status_code=502 if error.retryable else 422,
        detail={"code": "cloudflare_error", "message": str(error)},
    )


# Overview and settings -----------------------------------------------------------------------


def _settings_response(row: object) -> EmailSettingsWrite:
    return EmailSettingsWrite.model_validate(row, from_attributes=True)


async def _problem(db: AsyncSession, enabled: bool) -> str | None:
    if not settings.email_enabled:
        return "Email is switched off on the server (EMAIL_ENABLED)."
    if not enabled:
        return "Email is switched off in the settings below."
    if not await db.scalar(select(func.count()).select_from(EmailTransport)):
        return "Add a connection to start sending."
    if not await db.scalar(select(func.count()).select_from(EmailSender)):
        return "Add a sender: the address your emails come from."
    if not await email_available(db):
        return "No enabled sender can send security emails."
    return None


@router.get("/overview", response_model=EmailOverview, dependencies=[READ])
async def email_overview(db: AsyncSession = Depends(get_db)) -> EmailOverview:
    now = datetime.now(UTC)
    email_settings = await get_settings(db)
    available = await email_available(db)
    today = now.date()
    days = {
        (today - timedelta(days=offset)).isoformat(): EmailDay(
            day=(today - timedelta(days=offset)).isoformat()
        )
        for offset in reversed(range(OVERVIEW_DAYS))
    }
    day_column = func.date(EmailMessage.created_at)
    for day, status, count in await db.execute(
        select(day_column, EmailMessage.status, func.count())
        .where(EmailMessage.created_at > now - timedelta(days=OVERVIEW_DAYS))
        .group_by(day_column, EmailMessage.status)
    ):
        entry = days.get(day.isoformat() if isinstance(day, date) else str(day))
        if entry is None:
            continue
        name = status if status in ("sent", "failed") else "other"
        setattr(entry, name, getattr(entry, name) + count)

    async def recent(status: str) -> int:
        return (
            await db.scalar(
                select(func.count())
                .select_from(EmailMessage)
                .where(
                    EmailMessage.status == status,
                    EmailMessage.created_at > now - timedelta(days=1),
                )
            )
            or 0
        )

    waiting = EmailMessage.status.in_(("queued", "sending"))
    worker = worker_status()
    return EmailOverview(
        available=available,
        problem=None if available else await _problem(db, email_settings.enabled),
        worker_running=worker.running,
        worker_last_run_at=worker.last_run_at,
        development_drop=settings.email_dev_drop_dir is not None,
        settings=_settings_response(email_settings),
        queued=await db.scalar(select(func.count()).select_from(EmailMessage).where(waiting)) or 0,
        oldest_queued_at=await db.scalar(select(func.min(EmailMessage.created_at)).where(waiting)),
        failed_last_day=await recent("failed"),
        sent_last_day=await recent("sent"),
        days=list(days.values()),
        apps={app_id: app.name for app_id, app in APPLICATIONS.items()},
        categories=CATEGORY_LABELS,
    )


@router.put("/settings", response_model=EmailSettingsWrite, dependencies=[*SENSITIVE, MANAGE])
async def save_email_settings(
    payload: EmailSettingsWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EmailSettingsWrite:
    row = await get_settings(db, for_update=True)
    changed = [name for name, value in payload.model_dump().items() if getattr(row, name) != value]
    for name in changed:
        setattr(row, name, getattr(payload, name))
    if changed:
        audit(db, actor, "email.settings_updated", "email", "settings", ", ".join(changed))
    await db.commit()
    return _settings_response(row)


# Connections ---------------------------------------------------------------------------------


async def _transport(db: AsyncSession, transport_id: str) -> EmailTransport:
    row = await db.get(EmailTransport, transport_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Connection not found")
    return row


async def _transport_response(db: AsyncSession, row: EmailTransport) -> TransportResponse:
    senders = await db.scalar(
        select(func.count()).select_from(EmailSender).where(EmailSender.transport_id == row.id)
    )
    values = {
        name: getattr(row, name)
        for name in TransportResponse.model_fields
        if name not in ("has_secret", "sender_count")
    }
    return TransportResponse(
        **values,
        has_secret=bool(row.encrypted_api_token or row.encrypted_smtp_password),
        sender_count=senders or 0,
    )


def _token(row: EmailTransport) -> str:
    if row.kind != "cloudflare" or not row.encrypted_api_token:
        raise HTTPException(status_code=409, detail="This isn't a Cloudflare connection")
    try:
        return decrypt_secret(row.encrypted_api_token)
    except ValueError as error:
        raise HTTPException(
            status_code=409, detail="The stored token can't be read. Enter it again."
        ) from error


def _client(row: EmailTransport) -> CloudflareClient:
    return email_connections.cloudflare_client(_token(row), row.cloudflare_account_id)


async def _check(row: EmailTransport) -> tuple[ConnectionCheck, str | None]:
    """The connection's steps, and the Cloudflare account it turned out to belong to."""
    if row.kind == "cloudflare":
        found = await email_connections.inspect_cloudflare(_token(row), row.cloudflare_account_id)
        steps, ok, account_id = found.steps, found.ok, found.account_id
    else:
        password = row.encrypted_smtp_password
        step = await email_connections.check_smtp(
            SmtpTransport(
                host=row.smtp_host or "",
                port=row.smtp_port or 0,
                security=row.smtp_security or "tls",
                username=row.smtp_username,
                password=decrypt_secret(password) if password else None,
            )
        )
        steps, ok, account_id = [step], step.ok, None
    row.last_verified_at = datetime.now(UTC) if ok else row.last_verified_at
    row.last_error = (
        None if ok else next((step.detail for step in steps if not step.ok), "Check failed")[:500]
    )
    return (
        ConnectionCheck(
            ok=ok, steps=[CheckStep(name=s.name, ok=s.ok, detail=s.detail) for s in steps]
        ),
        account_id,
    )


async def _apply(row: EmailTransport, payload: TransportWrite) -> None:
    """Copy the form onto the row; new credentials must work before they're saved."""
    row.name, row.enabled = payload.name.strip(), payload.enabled
    row.kind = payload.kind
    before = (row.smtp_host, row.smtp_port, row.smtp_security, row.smtp_username)
    credentials_changed = False
    if payload.kind == "cloudflare":
        credentials_changed = bool(payload.api_token) or (
            row.cloudflare_account_id != payload.cloudflare_account_id
        )
        if payload.api_token:
            row.encrypted_api_token = encrypt_secret(payload.api_token)
        elif not row.encrypted_api_token:
            raise HTTPException(status_code=422, detail="Paste a Cloudflare API token")
        row.cloudflare_account_id = payload.cloudflare_account_id
        row.delivery_method = payload.delivery_method
        row.fallback_enabled = payload.fallback_enabled
        row.smtp_host = row.smtp_port = row.smtp_security = row.smtp_username = None
        row.encrypted_smtp_password = None
    else:
        after = (
            payload.smtp_host,
            payload.smtp_port,
            payload.smtp_security,
            payload.smtp_username,
        )
        server_changed = after[0] != before[0]
        credentials_changed = after != before or bool(payload.smtp_password)
        # A stored password never follows a change of server: that would hand it to the new one.
        if server_changed and not payload.smtp_password:
            row.encrypted_smtp_password = None
        row.smtp_host, row.smtp_port, row.smtp_security, row.smtp_username = after
        if payload.smtp_password:
            row.encrypted_smtp_password = encrypt_secret(payload.smtp_password)
        row.encrypted_api_token = row.cloudflare_account_id = None
        row.delivery_method = "smtp"
    if credentials_changed:
        check, account_id = await _check(row)
        if not check.ok:
            problem = "; ".join(f"{s.name}: {s.detail}" for s in check.steps if not s.ok)
            raise HTTPException(
                status_code=422, detail={"code": "connection_failed", "message": problem[:500]}
            )
        row.cloudflare_account_id = row.cloudflare_account_id or account_id


@router.get("/transports", response_model=list[TransportResponse], dependencies=[READ])
async def list_transports(db: AsyncSession = Depends(get_db)) -> list[TransportResponse]:
    rows = await db.scalars(select(EmailTransport).order_by(EmailTransport.created_at))
    return [await _transport_response(db, row) for row in rows]


@router.post(
    "/transports",
    response_model=TransportResponse,
    status_code=201,
    dependencies=[*SENSITIVE, MANAGE],
)
async def create_transport(
    payload: TransportWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TransportResponse:
    row = EmailTransport(name=payload.name, kind=payload.kind)
    await _apply(row, payload)
    db.add(row)
    await db.flush()
    audit(
        db, actor, "email.connection_added", "email_transport", row.id, f"{row.name} ({row.kind})"
    )
    await db.commit()
    return await _transport_response(db, row)


@router.put(
    "/transports/{transport_id}",
    response_model=TransportResponse,
    dependencies=[*SENSITIVE, MANAGE],
)
async def update_transport(
    transport_id: str,
    payload: TransportWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TransportResponse:
    row = await _transport(db, transport_id)
    await _apply(row, payload)
    secret = "; credentials replaced" if payload.api_token or payload.smtp_password else ""
    audit(
        db,
        actor,
        "email.connection_updated",
        "email_transport",
        row.id,
        f"{row.name} ({row.kind}); enabled={row.enabled}{secret}",
    )
    await db.commit()
    return await _transport_response(db, row)


@router.delete("/transports/{transport_id}", status_code=204, dependencies=[*SENSITIVE, MANAGE])
async def delete_transport(
    transport_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    row = await _transport(db, transport_id)
    if await db.scalar(select(EmailSender.id).where(EmailSender.transport_id == row.id).limit(1)):
        raise HTTPException(
            status_code=409, detail="Move or remove the senders that use this connection first"
        )
    audit(db, actor, "email.connection_removed", "email_transport", row.id, row.name)
    await db.delete(row)
    await db.commit()


@router.post(
    "/transports/{transport_id}/check",
    response_model=ConnectionCheck,
    dependencies=[*SENSITIVE, MANAGE],
)
async def check_transport(transport_id: str, db: AsyncSession = Depends(get_db)) -> ConnectionCheck:
    row = await _transport(db, transport_id)
    check, _ = await _check(row)
    await db.commit()
    return check


# Cloudflare ----------------------------------------------------------------------------------


@router.post(
    "/cloudflare/inspect",
    response_model=CloudflareInspectResponse,
    dependencies=[*SENSITIVE, MANAGE],
)
async def inspect_cloudflare_token(
    payload: CloudflareInspectRequest, db: AsyncSession = Depends(get_db)
) -> CloudflareInspectResponse:
    """What a token can do, before saving it: its account, and whether SMTP and the API work."""
    if payload.api_token and payload.api_token.strip():
        token = payload.api_token.strip()
    elif payload.transport_id:
        token = _token(await _transport(db, payload.transport_id))
    else:
        raise HTTPException(status_code=422, detail="Paste a Cloudflare API token")
    found = await email_connections.inspect_cloudflare(token, payload.account_id)
    return CloudflareInspectResponse(
        ok=found.ok,
        owner=found.owner,
        expires_on=found.expires_on,
        account_id=found.account_id,
        accounts=found.accounts,
        steps=[CheckStep(name=s.name, ok=s.ok, detail=s.detail) for s in found.steps],
    )


@router.get(
    "/transports/{transport_id}/domains",
    response_model=list[SendingDomain],
    dependencies=[MANAGE],
)
async def list_sending_domains(
    transport_id: str, db: AsyncSession = Depends(get_db)
) -> list[SendingDomain]:
    """The Cloudflare zones the token can see and the domains set up to send from them."""
    client = _client(await _transport(db, transport_id))
    try:
        rows = await email_connections.sending_domains(client)
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error
    return [SendingDomain.model_validate(row) for row in rows]


@router.post(
    "/transports/{transport_id}/domains",
    response_model=SendingDomain,
    status_code=201,
    dependencies=[*SENSITIVE, MANAGE],
)
async def add_sending_domain(
    transport_id: str,
    payload: SendingDomainCreate,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SendingDomain:
    """Set a domain (or subdomain) up for sending; Cloudflare adds its DNS records."""
    client = _client(await _transport(db, transport_id))
    try:
        zone = next((z for z in await client.zones() if z["id"] == payload.zone_id), None)
        if zone is None:
            raise HTTPException(status_code=404, detail="The token can't see that zone")
        if payload.name != zone["name"] and not payload.name.endswith(f".{zone['name']}"):
            raise HTTPException(status_code=422, detail=f"Use {zone['name']} or a subdomain of it")
        created = await client.create_sending_domain(payload.zone_id, payload.name)
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error
    audit(db, actor, "email.domain_added", "email_transport", transport_id, payload.name)
    await db.commit()
    return SendingDomain.model_validate(
        {**created, "zone_id": zone["id"], "zone_name": zone["name"]}
    )


@router.delete(
    "/transports/{transport_id}/domains/{zone_id}/{tag}",
    status_code=204,
    dependencies=[*SENSITIVE, MANAGE],
)
async def remove_sending_domain(
    transport_id: str,
    zone_id: str,
    tag: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    client = _client(await _transport(db, transport_id))
    try:
        await client.delete_sending_domain(zone_id, tag)
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error
    audit(db, actor, "email.domain_removed", "email_transport", transport_id, tag)
    await db.commit()


@router.get(
    "/transports/{transport_id}/domains/{zone_id}/{tag}/dns",
    response_model=list[DnsRecord],
    dependencies=[MANAGE],
)
async def sending_domain_dns(
    transport_id: str, zone_id: str, tag: str, db: AsyncSession = Depends(get_db)
) -> list[DnsRecord]:
    """The records Cloudflare expects (SPF, DKIM, DMARC, bounces)."""
    client = _client(await _transport(db, transport_id))
    try:
        rows = await client.sending_dns(zone_id, tag)
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error
    return [DnsRecord.model_validate(row) for row in rows]


@router.post(
    "/transports/{transport_id}/domains/{zone_id}/{tag}/dns",
    response_model=list[DnsRecord],
    dependencies=[*SENSITIVE, MANAGE],
)
async def repair_sending_domain_dns(
    transport_id: str,
    zone_id: str,
    tag: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DnsRecord]:
    """Have Cloudflare put missing or wrong records right."""
    client = _client(await _transport(db, transport_id))
    try:
        await client.fix_sending_dns(zone_id, tag)
        rows = await client.sending_dns(zone_id, tag)
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error
    audit(db, actor, "email.domain_dns_repaired", "email_transport", transport_id, tag)
    await db.commit()
    return [DnsRecord.model_validate(row) for row in rows]


@router.get("/transports/{transport_id}/limits", dependencies=[READ])
async def sending_limits(
    transport_id: str, db: AsyncSession = Depends(get_db)
) -> dict[str, object]:
    """Cloudflare's sending quota for the account, as Cloudflare reports it."""
    client = _client(await _transport(db, transport_id))
    try:
        return await client.limits()
    except CloudflareAPIError as error:
        raise cloudflare_error(error) from error


# Senders -------------------------------------------------------------------------------------


async def _sender(db: AsyncSession, sender_id: str) -> EmailSender:
    row = await db.get(EmailSender, sender_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Sender not found")
    return row


async def _save_sender(db: AsyncSession, row: EmailSender, payload: SenderWrite) -> None:
    await _transport(db, payload.transport_id)
    for name, value in payload.model_dump().items():
        setattr(row, name, value)
    others = await db.scalar(
        select(func.count()).select_from(EmailSender).where(EmailSender.id != row.id)
    )
    if not others:
        row.is_default = True  # the only sender has to be the one everything falls back to
    db.add(row)
    try:
        await db.flush()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(status_code=409, detail="That address is already a sender") from error
    if row.is_default:
        await db.execute(
            update(EmailSender)
            .where(EmailSender.id != row.id, EmailSender.is_default.is_(True))
            .values(is_default=False)
        )


@router.get("/senders", response_model=list[SenderResponse], dependencies=[READ])
async def list_senders(db: AsyncSession = Depends(get_db)) -> list[EmailSender]:
    rows = await db.scalars(
        select(EmailSender)
        .order_by(EmailSender.is_default.desc(), EmailSender.address)
        .execution_options(populate_existing=True)
    )
    return list(rows)


@router.post(
    "/senders", response_model=SenderResponse, status_code=201, dependencies=[*SENSITIVE, MANAGE]
)
async def create_sender(
    payload: SenderWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EmailSender:
    row = EmailSender()
    await _save_sender(db, row, payload)
    audit(db, actor, "email.sender_added", "email_sender", row.id, row.address)
    await db.commit()
    return row


@router.put(
    "/senders/{sender_id}", response_model=SenderResponse, dependencies=[*SENSITIVE, MANAGE]
)
async def update_sender(
    sender_id: str,
    payload: SenderWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EmailSender:
    row = await _sender(db, sender_id)
    await _save_sender(db, row, payload)
    audit(
        db,
        actor,
        "email.sender_updated",
        "email_sender",
        row.id,
        f"{row.address}; enabled={row.enabled}; default={row.is_default}",
    )
    await db.commit()
    return row


@router.delete("/senders/{sender_id}", status_code=204, dependencies=[*SENSITIVE, MANAGE])
async def delete_sender(
    sender_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    row = await _sender(db, sender_id)
    others = await db.scalar(select(func.count()).select_from(EmailSender))
    if row.is_default and (others or 0) > 1:
        raise HTTPException(status_code=409, detail="Make another sender the default first")
    audit(db, actor, "email.sender_removed", "email_sender", row.id, row.address)
    await db.delete(row)
    await db.commit()


@router.post("/senders/{sender_id}/test", status_code=202, dependencies=[*SENSITIVE, MANAGE])
async def send_test_message(
    sender_id: str,
    payload: TestMessageRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Queue a test email from this sender; follow it in the outbox by the returned id."""
    row = await _sender(db, sender_id)
    transport = await _transport(db, row.transport_id)
    if not row.enabled or not transport.enabled:
        raise HTTPException(status_code=409, detail="Turn the sender and its connection on first")
    message = await queue_email(
        db,
        template="test_message",
        to=payload.to,
        sender_id=row.id,
        app_id=row.apps[0] if len(row.apps) == 1 else None,
        context={
            "sender": f"{row.display_name} <{row.address}>",
            "transport": transport.name,
            "requested_by": f"@{actor.username}",
            "when": when(),
        },
        force=True,
    )
    if message is None:
        raise HTTPException(status_code=409, detail="Email is switched off")
    audit(db, actor, "email.test_sent", "email_sender", row.id, f"From {row.address}")
    await db.commit()
    return {"message_id": message.id}
