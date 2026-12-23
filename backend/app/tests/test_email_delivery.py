"""The outbox: choosing a sender, delivering, retrying, and respecting people's choices."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.db.models import (
    AccountToken,
    EmailMessage,
    EmailSender,
    EmailSuppression,
    EmailTransport,
    User,
)
from app.services import notifications
from app.services.email import (
    EmailWorker,
    email_available,
    process_due,
    queue_email,
    unsubscribe_token,
)
from app.services.email.service import get_settings, purge, resolve_sender
from app.services.email.transports import EmailDeliveryError
from app.tests.helpers import set_up_email

ADDRESS = "someone@example.test"


async def _queue(db, *, to: str = ADDRESS, **options) -> EmailMessage | None:
    message = await queue_email(
        db,
        template="admin_message",
        to=to,
        context={"subject": "Hello", "body": "First line.\n\nSecond line."},
        **options,
    )
    await db.commit()
    return message


async def _member(db, **values) -> User:
    user = User(
        username="member",
        display_name="Member",
        email=ADDRESS,
        email_verified_at=datetime.now(UTC),
        **values,
    )
    db.add(user)
    await db.commit()
    return user


async def _make_due(db, message: EmailMessage) -> None:
    message.next_attempt_at = datetime.now(UTC) - timedelta(seconds=1)
    await db.commit()


@pytest.mark.asyncio
async def test_a_message_goes_out_once_and_its_body_is_erased(db) -> None:
    mailbox = await set_up_email(db, reply_to="help@hungernet.dev")
    message = await _queue(db, to="  Someone@Example.TEST ")
    assert message.status == "queued"
    assert message.payload and "Second line" not in message.payload  # encrypted

    [sent] = await mailbox.deliver(db)
    assert (sent.from_address, sent.from_name) == ("noreply@hungernet.dev", "HungerNet")
    assert (sent.to_address, sent.reply_to) == (ADDRESS, "help@hungernet.dev")
    assert "Second line." in sent.text and "<p" in sent.html
    assert (message.status, message.payload, message.attempts) == ("sent", None, 1)
    assert message.provider_message_id == "id-1" and message.sent_at is not None
    assert await mailbox.deliver(db) == []


@pytest.mark.asyncio
async def test_failures_are_retried_with_growing_delays_then_given_up_on(db) -> None:
    mailbox = await set_up_email(db)
    mailbox.fail_with = EmailDeliveryError("Server is down", reachable=False)
    message = await _queue(db)
    delays = []
    while message.status == "queued":
        assert await process_due(db) == 1
        assert await process_due(db) == 0  # not before its next turn
        if message.status == "queued":
            next_attempt = message.next_attempt_at.replace(tzinfo=UTC)
            delays.append(round((next_attempt - datetime.now(UTC)).total_seconds()))
            await _make_due(db, message)
    assert [round(delay, -1) for delay in delays] == [30, 120, 600, 1800, 7200]
    assert message.status == "failed" and message.last_error == "Server is down"
    transport = await db.scalar(select(EmailTransport))
    assert transport.last_error == "Server is down"

    # The body is kept, so an admin can try again once the server is back.
    mailbox.fail_with = None
    message.status, message.attempts = "queued", 0
    await _make_due(db, message)
    assert len(await mailbox.deliver(db)) == 1
    assert transport.last_error is None


@pytest.mark.asyncio
async def test_permanent_refusals_and_expired_messages_are_not_retried(db) -> None:
    mailbox = await set_up_email(db)
    mailbox.fail_with = EmailDeliveryError("No such user", permanent=True)
    refused = await _queue(db)
    await mailbox.deliver(db)
    assert (refused.status, refused.attempts) == ("failed", 1)

    mailbox.fail_with = None
    late = await _queue(db, expires_in=timedelta(seconds=-1))
    assert await mailbox.deliver(db) == []
    assert (late.status, late.payload) == ("expired", None)


@pytest.mark.asyncio
async def test_a_send_that_died_midway_is_picked_up_again(db) -> None:
    mailbox = await set_up_email(db)
    message = await _queue(db)
    message.status = "sending"
    message.locked_until = datetime.now(UTC) + timedelta(minutes=1)
    await db.commit()
    assert await mailbox.deliver(db) == []  # another process may be sending it
    message.locked_until = datetime.now(UTC) - timedelta(seconds=1)
    await db.commit()
    assert len(await mailbox.deliver(db)) == 1


@pytest.mark.asyncio
async def test_urgent_mail_goes_first(db) -> None:
    mailbox = await set_up_email(db)
    user = await _member(db)
    await _queue(db)
    await notifications.send_sudo_code(db, user)
    await db.commit()
    first, second = await mailbox.deliver(db)
    assert "confirmation code" in first.subject and second.subject == "Hello"


@pytest.mark.asyncio
async def test_suppressed_and_flooded_addresses_get_nothing(db) -> None:
    mailbox = await set_up_email(db)
    db.add(EmailSuppression(address="blocked@example.test"))
    (await get_settings(db, for_update=True)).recipient_hourly_limit = 2
    await db.commit()
    assert (await _queue(db, to="blocked@example.test")).status == "suppressed"
    assert (await _queue(db, to="blocked@example.test", force=True)).status == "queued"
    assert [(await _queue(db)).status for _ in range(3)] == ["queued", "queued", "cancelled"]
    assert len(await mailbox.deliver(db)) == 3


@pytest.mark.asyncio
async def test_other_mail_never_holds_back_security_mail(db) -> None:
    await set_up_email(db)
    user = await _member(db)
    (await get_settings(db, for_update=True)).recipient_hourly_limit = 2
    await db.commit()
    assert [(await _queue(db)).status for _ in range(3)] == ["queued", "queued", "cancelled"]
    for _ in range(3):
        await notifications.send_sudo_code(db, user)
        await db.commit()
    codes = await db.scalars(
        select(EmailMessage.status)
        .where(EmailMessage.category == "security")
        .order_by(EmailMessage.created_at)
    )
    # Security mail has the same limit, of its own.
    assert list(codes) == ["queued", "queued", "cancelled"]


@pytest.mark.asyncio
async def test_nothing_is_queued_twice_or_while_email_is_off(db) -> None:
    assert not await email_available(db)
    assert await _queue(db) is None
    await set_up_email(db)
    assert await _queue(db, idempotency_key="once") is not None
    assert await _queue(db, idempotency_key="once") is None
    (await get_settings(db, for_update=True)).enabled = False
    await db.commit()
    assert not await email_available(db)
    assert await _queue(db) is None


@pytest.mark.asyncio
async def test_the_most_specific_sender_wins(db) -> None:
    mailbox = await set_up_email(db)
    transport_id = await db.scalar(select(EmailTransport.id))

    def sender(address: str, **values) -> EmailSender:
        row = EmailSender(transport_id=transport_id, address=address, display_name="Test", **values)
        db.add(row)
        return row

    smp = sender("play@hungersmp.com", apps=["hungersmp"])
    security = sender("security@hungernet.dev", categories=["security"])
    both = sender("security@hungersmp.com", apps=["hungersmp"], categories=["security"])
    await db.commit()

    async def chosen(app_id: str | None, category: str) -> str:
        return (await resolve_sender(db, app_id=app_id, category=category)).address

    assert await chosen("hungersmp", "security") == both.address
    assert await chosen("hungersmp", "activity") == smp.address
    assert await chosen(None, "security") == security.address
    assert await chosen("vigilclient", "activity") == "noreply@hungernet.dev"

    # A message whose sender is switched off before it goes out leaves from the next best one.
    message = await _queue(db, app_id="hungersmp")
    assert message.from_address == smp.address
    smp.enabled = False
    await db.commit()
    [sent] = await mailbox.deliver(db)
    assert sent.from_address == "noreply@hungernet.dev"


@pytest.mark.asyncio
async def test_optional_mail_respects_preferences_and_security_mail_does_not(db) -> None:
    mailbox = await set_up_email(db)
    user = await _member(db, email_preferences={"activity": False})
    offer = {"from_name": "Sam", "project": "Lumen", "url": notifications.projects_url()}
    assert not await notifications.activity(db, user, "project_transfer_offered", **offer)
    assert await notifications.security_notice(db, user, "mfa_disabled")
    user.email_preferences = {}
    assert await notifications.activity(db, user, "project_transfer_offered", **offer)
    await db.commit()

    notice, activity = await mailbox.deliver(db)
    assert "Two-factor" in notice.subject and notice.headers == {}
    assert activity.subject == "Sam offered you Lumen"
    assert activity.headers["List-Unsubscribe"].startswith("<https://api.hungernet.dev/api/v1/")
    assert "/unsubscribe#token=" in activity.text

    user.email_verified_at = None
    assert not await notifications.security_notice(db, user, "mfa_disabled")


@pytest.mark.asyncio
async def test_unsubscribe_links_work_without_signing_in(client, db) -> None:
    user = await _member(db)
    token = unsubscribe_token(user.id, "activity")
    page = await client.get("/api/v1/email/unsubscribe", params={"token": token})
    assert page.status_code == 303
    assert page.headers["location"].endswith(f"/unsubscribe#token={token}")

    async def post(**params) -> dict:
        response = await client.post(
            "/api/v1/email/unsubscribe",
            params={"token": token, **params},
            content="List-Unsubscribe=One-Click",
            headers={"Content-Type": "application/x-www-form-urlencoded", "Origin": ""},
        )
        assert response.status_code == 200
        return response.json()

    first = await post()
    assert first == {"category": "activity", "email": "s••••••@example.test", "subscribed": False}
    await db.refresh(user)
    assert user.email_preferences == {"offers": False, "teams": False}
    assert (await post(resubscribe=True))["subscribed"] is True

    status = "/api/v1/email/unsubscribe/status"
    assert (await client.get(status, params={"token": token})).json()["subscribed"] is True
    # Security mail can't be turned off, and nobody can make up a link for someone else.
    for forged in (unsubscribe_token(user.id, "security"), token[:-6] + "AAAAAA", "é" * 20):
        response = await client.get(status, params={"token": forged})
        assert response.status_code == 400


@pytest.mark.asyncio
async def test_the_worker_wakes_as_soon_as_mail_is_committed(sessions) -> None:
    async with sessions() as db:
        mailbox = await set_up_email(db)
    worker = asyncio.create_task(EmailWorker(sessions).run())
    try:
        await asyncio.sleep(0.2)  # idle by now: it would only look again after 5 seconds
        async with sessions() as db:
            await _queue(db)
        async with asyncio.timeout(3):
            while not mailbox.sent:
                await asyncio.sleep(0.02)
    finally:
        worker.cancel()
        await asyncio.gather(worker, return_exceptions=True)


@pytest.mark.asyncio
async def test_old_messages_and_spent_links_are_deleted(db) -> None:
    await set_up_email(db)
    user = await _member(db)
    long_ago = datetime.now(UTC) - timedelta(days=40)
    sent, waiting = await _queue(db), await _queue(db)
    sent.status, sent.created_at, waiting.created_at = "sent", long_ago, long_ago
    for name, expires_at in (("old", long_ago), ("live", datetime.now(UTC) + timedelta(hours=1))):
        db.add(
            AccountToken(
                user_id=user.id, purpose="verify_email", token_hash=name, expires_at=expires_at
            )
        )
    await db.commit()
    assert await purge(db) == {"messages": 1, "tokens": 1}
    assert list(await db.scalars(select(EmailMessage.id))) == [waiting.id]
