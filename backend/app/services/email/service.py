"""The outbox: queue a templated message, pick the sender, deliver with retries.

``queue_email`` renders a template, chooses the sender (the most specific enabled sender for the
app and kind of mail), encrypts the body and stores the message. A background worker in the API
process (``EmailWorker``) claims due messages and delivers them; failures are retried with
backoff (30 s, 2 min, 10 min, 30 min, 2 h, 6 h) unless they're permanent or the message expired
(password reset links do). Claims are row-level, so several API processes can run workers.

Mail is only sent to an account's address once it is verified, except the verification itself,
the confirmation sent to a new address, and password reset links. Those never carry names people
typed in (a display name would let anyone send their own text to a stranger). Optional kinds of
mail respect the person's email preferences and carry one-click unsubscribe headers.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, event, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.orm import SessionTransaction, selectinload

from app.core.config import PUBLIC_API_URL, settings
from app.core.security import decrypt_secret, encrypt_secret
from app.db.base import rows_changed
from app.db.models import (
    AccountToken,
    EmailMessage,
    EmailSender,
    EmailSettings,
    EmailSuppression,
    EmailTransport,
    User,
)
from app.services import topics
from app.services.email.cloudflare import CloudflareClient
from app.services.email.templates import TEMPLATES, account_link, render_template
from app.services.email.transports import (
    CloudflareApiTransport,
    CloudflareSmtpTransport,
    DeliveryResult,
    EmailDeliveryError,
    FallbackTransport,
    FileDropTransport,
    OutgoingEmail,
    SmtpTransport,
    Transport,
)

logger = logging.getLogger("hungernet.api")

BACKOFF_SECONDS = (30, 120, 600, 1800, 7200, 21600)
CLAIM_SECONDS = 300
PRIORITY = {"security": 10, "account": 5, "system": 5, "test": 5, "sign_in": 3, "activity": 0}
FINAL_STATUSES = ("sent", "failed", "cancelled", "suppressed", "expired")

# Tests (and nothing else) swap the real transports for a recorder.
_transport_override: Callable[[EmailTransport | None], Transport] | None = None


def set_transport_override(factory: Callable[[EmailTransport | None], Transport] | None) -> None:
    global _transport_override
    _transport_override = factory


def _now() -> datetime:
    return datetime.now(UTC)


def _aware(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def mask_email(address: str | None) -> str:
    """``n•••@example.com``. Bullets, because templates read ``**`` as bold."""
    if not address or "@" not in address:
        return ""
    name, _, domain = address.partition("@")
    return f"{name[:1]}{'•' * max(2, min(len(name) - 1, 6))}@{domain}"


# Settings and configuration ------------------------------------------------------------------


async def get_settings(db: AsyncSession, *, for_update: bool = False) -> EmailSettings:
    """The email settings (one row, created by the migration).

    Without the row (a database made by ``create_all``, as in tests) the defaults are returned
    unsaved, so reading settings never writes; ``for_update`` (saving them) stores the row.
    """
    row = await db.get(EmailSettings, 1, with_for_update=for_update or None)
    if row is None:
        row = EmailSettings(
            id=1,
            enabled=True,
            sign_in_alerts=True,
            error_alert_recipients=[],
            retention_days=30,
            recipient_hourly_limit=30,
            updated_at=_now(),
        )
        if for_update:
            db.add(row)
            await db.flush()
    return row


async def _senders(db: AsyncSession) -> list[EmailSender]:
    rows = await db.scalars(
        select(EmailSender)
        .join(EmailTransport, EmailSender.transport_id == EmailTransport.id)
        .where(EmailSender.enabled.is_(True), EmailTransport.enabled.is_(True))
        .options(selectinload(EmailSender.transport))
        .order_by(EmailSender.created_at)
    )
    return list(rows.all())


async def email_available(db: AsyncSession) -> bool:
    """Whether mail can go out at all: switched on, and some sender (or the dev drop) exists."""
    if not settings.email_enabled:
        return False
    if not (await get_settings(db)).enabled:
        return False
    if settings.email_dev_drop_dir:
        return True
    # Security mail is what has to get through; other kinds fall back to the same sender.
    return await resolve_sender(db, app_id=None, category="security") is not None


def _score(sender: EmailSender, app_id: str | None, category: str) -> int:
    if sender.apps and app_id not in sender.apps:
        return -1
    if sender.categories and category not in sender.categories:
        return -1
    return (2 if sender.apps else 0) + (1 if sender.categories else 0)


async def resolve_sender(
    db: AsyncSession, *, app_id: str | None, category: str, sender_id: str | None = None
) -> EmailSender | None:
    senders = await _senders(db)
    if sender_id:
        return next((sender for sender in senders if sender.id == sender_id), None)
    ranked = [
        (score, sender.is_default, sender)
        for sender in senders
        if (score := _score(sender, app_id, category)) >= 0
    ]
    if not ranked:
        # Nothing is set up for this kind of mail: better from the default address than never.
        return next((sender for sender in senders if sender.is_default), None)
    ranked.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return ranked[0][2]


# Unsubscribe tokens --------------------------------------------------------------------------


def _unsubscribe_signature(user_id: str, topic: str, secret: str) -> str:
    key = hashlib.sha256(b"HungerNet unsubscribe v1\0" + secret.encode()).digest()
    return hmac.new(key, f"{user_id}:{topic}".encode(), hashlib.sha256).hexdigest()[:32]


def unsubscribe_token(user_id: str, topic: str) -> str:
    raw = f"{user_id}:{topic}:{_unsubscribe_signature(user_id, topic, settings.jwt_secret)}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def read_unsubscribe_token(token: str) -> tuple[str, str] | None:
    try:
        raw = base64.urlsafe_b64decode(token + "=" * (-len(token) % 4)).decode()
        user_id, topic, signature = raw.split(":")
    except (ValueError, UnicodeDecodeError):
        return None
    if topic not in topics.EMAIL_TOPICS and topic not in topics.RETIRED:
        return None
    # Emails stay in mailboxes for years, so links signed with a former secret still work.
    secrets = [settings.jwt_secret, *settings.previous_jwt_secrets]
    if not any(
        hmac.compare_digest(
            signature.encode(), _unsubscribe_signature(user_id, topic, secret).encode()
        )
        for secret in secrets
    ):
        return None
    return user_id, topic


def verified_address(user: User | None) -> str | None:
    if user is None or not user.email or user.email_verified_at is None or not user.is_active:
        return None
    return user.email


# Queueing ------------------------------------------------------------------------------------


_wake: Callable[[], None] | None = None


def _wake_after_commit(db: AsyncSession) -> None:
    db.sync_session.info["email_wake"] = True


@event.listens_for(OrmSession, "after_transaction_end")
def _transaction_ended(session: OrmSession, transaction: SessionTransaction) -> None:
    # Only the outermost transaction: a savepoint's end publishes nothing yet.
    if transaction.parent is None and session.info.pop("email_wake", None) and _wake is not None:
        _wake()


async def queue_email(
    db: AsyncSession,
    *,
    template: str,
    to: str,
    context: dict[str, Any],
    user: User | None = None,
    to_name: str | None = None,
    app_id: str | None = None,
    sender_id: str | None = None,
    expires_in: timedelta | None = None,
    idempotency_key: str | None = None,
    force: bool = False,
    meta: dict[str, Any] | None = None,
) -> EmailMessage | None:
    """Store a message for delivery; check ``status == "queued"`` to know it will go out.

    Returns None when nothing was stored (email isn't set up, the person turned this kind of
    mail off, a repeated ``idempotency_key``). A message that won't go out (suppressed address,
    the hourly cap per recipient) is still stored, with that status, for the admin log.
    The caller commits; the worker is woken after the commit. ``force`` skips suppressions and
    quotas (admin test messages only).
    """
    spec = TEMPLATES[template]
    category = spec.category
    address = to.strip().lower()
    if not address or "@" not in address:
        return None
    if user is not None and spec.topic and not topics.wants_email(user, spec.topic):
        return None
    if not await email_available(db):
        logger.info("email_not_sent_unavailable", extra={"template": template})
        return None
    if idempotency_key and await db.scalar(
        select(EmailMessage.id).where(EmailMessage.idempotency_key == idempotency_key)
    ):
        return None

    message = EmailMessage(
        status="queued",
        priority=PRIORITY.get(category, 0),
        category=category,
        template=template,
        app_id=app_id,
        user_id=user.id if user is not None else None,
        to_address=address,
        to_name=to_name
        or (user.display_name if user is not None and verified_address(user) == address else None),
        subject="",
        next_attempt_at=_now(),
        expires_at=_now() + expires_in if expires_in else None,
        idempotency_key=idempotency_key,
        meta=meta or {},
    )

    email_settings = await get_settings(db)
    if not force:
        if await db.scalar(select(EmailSuppression.id).where(EmailSuppression.address == address)):
            message.status = "suppressed"
            message.last_error = "Address is on the suppression list"
        else:
            # Security mail has an allowance of its own, per account: nobody else's mail to
            # the address, however much, can hold back somebody's password reset.
            counted = (
                (EmailMessage.user_id == user.id, EmailMessage.category == "security")
                if user is not None and category == "security"
                else (EmailMessage.to_address == address,)
            )
            recent = await db.scalar(
                select(func.count())
                .select_from(EmailMessage)
                .where(
                    *counted,
                    EmailMessage.created_at > _now() - timedelta(hours=1),
                    EmailMessage.status.in_(("queued", "sending", "sent")),
                )
            )
            if (recent or 0) >= email_settings.recipient_hourly_limit:
                message.status = "cancelled"
                message.last_error = "Too many emails to this address in the last hour"

    unsubscribe_url = None
    headers: dict[str, str] = {}
    if user is not None and spec.topic:
        token = unsubscribe_token(user.id, spec.topic)
        unsubscribe_url = account_link(f"unsubscribe#token={token}")
        if settings.account_url.startswith("https://"):
            headers["List-Unsubscribe"] = f"<{PUBLIC_API_URL}/email/unsubscribe?token={token}>"
            headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    rendered = render_template(template, context, app_id=app_id, unsubscribe_url=unsubscribe_url)
    message.subject = rendered.subject

    if message.status == "queued":
        sender = await resolve_sender(db, app_id=app_id, category=category, sender_id=sender_id)
        if sender is not None:
            message.sender_id = sender.id
            message.transport_id = sender.transport_id
            message.from_address = sender.address
        message.payload = encrypt_secret(
            json.dumps({"html": rendered.html, "text": rendered.text, "headers": headers})
        )
    db.add(message)
    await db.flush()
    if message.status == "queued":
        _wake_after_commit(db)
    return message


# Delivery ------------------------------------------------------------------------------------


def build_transport(row: EmailTransport | None) -> Transport:
    if _transport_override is not None:
        return _transport_override(row)
    if settings.email_dev_drop_dir:
        return FileDropTransport(settings.email_dev_drop_dir)
    if row is None:
        raise EmailDeliveryError("No sender is configured")
    if row.kind == "cloudflare":
        if not row.encrypted_api_token:
            raise EmailDeliveryError("The Cloudflare connection has no token")
        token = decrypt_secret(row.encrypted_api_token)
        smtp = CloudflareSmtpTransport(token)
        api = (
            CloudflareApiTransport(CloudflareClient(token, account_id=row.cloudflare_account_id))
            if row.cloudflare_account_id
            else None
        )
        if row.delivery_method == "api" and api is not None:
            return FallbackTransport(api, smtp) if row.fallback_enabled else api
        return FallbackTransport(smtp, api) if row.fallback_enabled and api else smtp
    if not row.smtp_host or not row.smtp_port:
        raise EmailDeliveryError("The SMTP connection has no server")
    return SmtpTransport(
        host=row.smtp_host,
        port=row.smtp_port,
        security=row.smtp_security or "tls",
        username=row.smtp_username,
        password=decrypt_secret(row.encrypted_smtp_password)
        if row.encrypted_smtp_password
        else None,
    )


def _final(message: EmailMessage, status: str, error: str | None = None) -> None:
    message.status = status
    message.locked_until = None
    if error is not None:
        message.last_error = error[:500]
    # Failed messages keep their (encrypted) body until the retention purge so they can be
    # retried; everything else drops it now.
    if status != "failed":
        message.payload = None


async def deliver(db: AsyncSession, message: EmailMessage) -> None:
    """Send one claimed message and record the outcome (the caller commits)."""
    now = _now()
    expires_at = _aware(message.expires_at)
    if expires_at is not None and expires_at <= now:
        _final(message, "expired", "Expired before it could be sent")
        return
    if not message.payload:
        _final(message, "failed", "The message body is no longer available")
        return

    sender: EmailSender | None = None
    if message.sender_id:
        sender = await db.scalar(
            select(EmailSender)
            .where(EmailSender.id == message.sender_id)
            .options(selectinload(EmailSender.transport))
        )
    if sender is None or not sender.enabled or not sender.transport.enabled:
        sender = await resolve_sender(db, app_id=message.app_id, category=message.category)
    transport_row = sender.transport if sender is not None else None
    if sender is None and not settings.email_dev_drop_dir and _transport_override is None:
        _retry_or_fail(message, EmailDeliveryError("No enabled sender can send this message"))
        return

    try:
        body = json.loads(decrypt_secret(message.payload))
    except ValueError:
        _final(message, "failed", "The stored body can't be decrypted (did JWT_SECRET change?)")
        return
    from_address = sender.address if sender else "noreply@hungernet.dev"
    outgoing = OutgoingEmail(
        from_address=from_address,
        from_name=sender.display_name if sender else "HungerNet (development)",
        to_address=message.to_address,
        to_name=message.to_name,
        subject=message.subject,
        html=body["html"],
        text=body["text"],
        reply_to=sender.reply_to if sender else None,
        headers=body.get("headers") or {},
        reference=message.id,
    )
    message.sender_id = sender.id if sender else None
    message.transport_id = transport_row.id if transport_row else None
    message.from_address = from_address
    try:
        result: DeliveryResult = await build_transport(transport_row).send(outgoing)
    except EmailDeliveryError as error:
        if transport_row is not None:
            transport_row.last_error = str(error)[:500]
        _retry_or_fail(message, error)
        logger.warning(
            "email_delivery_failed",
            extra={"message_id": message.id, "permanent": error.permanent, "error": str(error)},
        )
        return
    except Exception as error:  # a bug or an unexpected library error: retry, don't lose it
        logger.exception("email_delivery_crashed", extra={"message_id": message.id})
        _retry_or_fail(message, EmailDeliveryError(f"Unexpected error: {type(error).__name__}"))
        return
    message.provider = result.provider
    message.provider_message_id = (result.provider_message_id or "")[:255] or None
    message.sent_at = now
    message.last_error = None
    if transport_row is not None:
        transport_row.last_used_at = now
        transport_row.last_error = None
    _final(message, "sent")


def _retry_or_fail(message: EmailMessage, error: EmailDeliveryError) -> None:
    if error.permanent or message.attempts >= message.max_attempts:
        _final(message, "failed", str(error))
        return
    delay = BACKOFF_SECONDS[min(message.attempts - 1, len(BACKOFF_SECONDS) - 1)]
    message.status = "queued"
    message.locked_until = None
    message.last_error = str(error)[:500]
    message.next_attempt_at = _now() + timedelta(seconds=max(delay, 1))


async def claim(db: AsyncSession, message_id: str) -> bool:
    now = _now()
    result = await db.execute(
        update(EmailMessage)
        .where(EmailMessage.id == message_id, EmailMessage.status == "queued")
        .values(
            status="sending",
            locked_until=now + timedelta(seconds=CLAIM_SECONDS),
            attempts=EmailMessage.attempts + 1,
        )
        .execution_options(synchronize_session=False)
    )
    await db.commit()
    return rows_changed(result) > 0


async def process_due(db: AsyncSession, *, limit: int = 20) -> int:
    """Deliver due messages; returns how many were attempted."""
    now = _now()
    # A worker that died mid-send leaves rows in "sending": put them back after the claim ends.
    await db.execute(
        update(EmailMessage)
        .where(EmailMessage.status == "sending", EmailMessage.locked_until < now)
        .values(status="queued", locked_until=None)
        .execution_options(synchronize_session=False)
    )
    await db.commit()
    ids = list(
        (
            await db.scalars(
                select(EmailMessage.id)
                .where(EmailMessage.status == "queued", EmailMessage.next_attempt_at <= now)
                .order_by(EmailMessage.priority.desc(), EmailMessage.created_at)
                .limit(limit)
            )
        ).all()
    )
    attempted = 0
    for message_id in ids:
        if not await claim(db, message_id):
            continue
        message = await db.get(EmailMessage, message_id, populate_existing=True)
        if message is None:
            continue
        attempted += 1
        await deliver(db, message)
        await db.commit()
    return attempted


async def purge(db: AsyncSession) -> dict[str, int]:
    """Retention: old final messages, and used or expired account tokens."""
    email_settings = await get_settings(db)
    cutoff = _now() - timedelta(days=max(1, email_settings.retention_days))
    messages = await db.execute(
        delete(EmailMessage).where(
            EmailMessage.created_at < cutoff, EmailMessage.status.in_(FINAL_STATUSES)
        )
    )
    tokens = await db.execute(
        delete(AccountToken).where(
            or_(
                AccountToken.expires_at < _now() - timedelta(days=1),
                AccountToken.used_at < _now() - timedelta(days=1),
            )
        )
    )
    await db.commit()
    return {"messages": rows_changed(messages), "tokens": rows_changed(tokens)}


@dataclass
class WorkerStatus:
    running: bool = False
    last_run_at: datetime | None = None


_worker_status = WorkerStatus()


def worker_status() -> WorkerStatus:
    return _worker_status


class EmailWorker:
    """Delivers queued mail in the background of the API process."""

    def __init__(self, session_factory: Any) -> None:
        self.session_factory = session_factory
        self._event = asyncio.Event()

    def wake(self) -> None:
        self._event.set()

    async def run(self) -> None:
        global _wake
        _wake = self.wake
        _worker_status.running = True
        try:
            while True:
                self._event.clear()  # first, so a wake during the run isn't lost
                attempted = 0
                try:
                    async with self.session_factory() as db:
                        attempted = await process_due(db)
                    _worker_status.last_run_at = _now()
                except asyncio.CancelledError:
                    raise
                except Exception:
                    logger.exception("email_worker_error")
                if attempted:
                    continue
                try:
                    await asyncio.wait_for(self._event.wait(), timeout=5)
                except TimeoutError:
                    pass
        finally:
            _worker_status.running = False
            _wake = None
