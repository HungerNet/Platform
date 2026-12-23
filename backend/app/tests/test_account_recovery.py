"""Confirming addresses, resetting passwords, recovery codes, and Sudo Mode by email."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException, Response
from sqlalchemy import select, update

from app.api.v1.endpoints import account
from app.api.v1.endpoints.auth import (
    check_password_reset,
    enter_sudo_mode,
    forgot_password,
    login,
    register,
    reset_password,
    send_sudo_email_code,
    setup_mfa,
    verify_email,
    verify_mfa,
)
from app.api.v1.endpoints.users import update_current_user
from app.db.models import AccountToken, Identity, Passkey, RecoveryCode, Session, User
from app.schemas.auth import (
    CredentialsRequest,
    EmailTokenRequest,
    ForgotPasswordRequest,
    MfaRequest,
    PasswordResetRequest,
    RegisterRequest,
    SudoRequest,
)
from app.schemas.user import PasswordSetupRequest, UserUpdateRequest
from app.services.auth_service import AuthService
from app.tests.helpers import (
    PASSWORD,
    link_token,
    make_request,
    set_up_email,
    sign_in,
    templates,
    totp_code,
)

NEW_PASSWORD = "violet harbor compass? 19"
ADDRESS = "member@example.test"


async def _register(db, email: str = ADDRESS, name: str = "Member") -> User:
    await register(
        RegisterRequest(email=email, display_name=name, password=PASSWORD, accept_terms=True),
        db,
        make_request(),
        Response(),
    )
    user = await db.scalar(select(User).where(User.email == email))
    assert user is not None
    return user


async def _verified(db, mailbox, email: str = ADDRESS) -> User:
    user = await _register(db, email)
    [message] = await mailbox.deliver(db)
    await verify_email(EmailTokenRequest(token=link_token(message)), make_request(), db)
    return user


async def _forgot(db, address: str = ADDRESS) -> None:
    result = await forgot_password(ForgotPasswordRequest(email=address), make_request(), db)
    assert result == {"accepted": True}


async def _status(awaitable) -> int:
    with pytest.raises(HTTPException) as error:
        await awaitable
    return error.value.status_code


@pytest.mark.asyncio
async def test_signing_up_sends_a_confirmation_that_works_once(db) -> None:
    mailbox = await set_up_email(db)
    user = await _register(db, name="Buy pills at evil.example")
    [message] = await mailbox.deliver(db)
    assert message.to_address == ADDRESS and user.email_verified_at is None
    # A display name would let anyone send their own words to a stranger's address.
    assert "evil.example" not in message.html + message.text + (message.to_name or "")

    token = EmailTokenRequest(token=link_token(message))
    confirmed = await verify_email(token, make_request(), db)
    assert confirmed.email == ADDRESS and not confirmed.changed
    assert user.email_verified_at is not None
    assert await _status(verify_email(token, make_request(), db)) == 400


@pytest.mark.asyncio
async def test_reset_signs_out_everywhere_and_works_once(db) -> None:
    mailbox = await set_up_email(db)
    user = await _verified(db, mailbox)
    await _forgot(db, ADDRESS.upper())
    [message] = await mailbox.deliver(db)
    token = link_token(message)

    check = await check_password_reset(EmailTokenRequest(token=token), make_request(), db)
    assert check.username == user.username and check.has_password

    payload = PasswordResetRequest(token=token, password=NEW_PASSWORD)
    assert await reset_password(payload, make_request(), db) == {"reset": True}
    open_sessions = await db.scalars(
        select(Session.id).where(Session.user_id == user.id, Session.revoked_at.is_(None))
    )
    assert list(open_sessions) == []
    [notice] = await mailbox.deliver(db)
    assert "password was changed" in notice.subject

    assert await _status(reset_password(payload, make_request(), db)) == 400
    old = CredentialsRequest(identifier=ADDRESS, password=PASSWORD)
    assert await _status(login(old, make_request(), Response(), db)) == 401
    new = CredentialsRequest(identifier=ADDRESS, password=NEW_PASSWORD)
    assert (await login(new, make_request(), Response(), db))["authenticated"]


@pytest.mark.asyncio
async def test_forgot_password_says_nothing_about_accounts_and_is_limited(db) -> None:
    mailbox = await set_up_email(db)
    await _forgot(db, "nobody@example.test")
    assert await mailbox.deliver(db) == []
    await _verified(db, mailbox)
    for _ in range(5):
        await _forgot(db)
    assert len(await mailbox.deliver(db)) == 3


@pytest.mark.asyncio
async def test_old_and_expired_links_stop_working(db) -> None:
    mailbox = await set_up_email(db)
    await _verified(db, mailbox)
    await _forgot(db)
    await _forgot(db)
    first, second = await mailbox.deliver(db)
    first_token = EmailTokenRequest(token=link_token(first))
    assert await _status(check_password_reset(first_token, make_request(), db)) == 400
    await db.execute(
        update(AccountToken).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    db.expire_all()
    second_token = EmailTokenRequest(token=link_token(second))
    assert await _status(check_password_reset(second_token, make_request(), db)) == 400


@pytest.mark.asyncio
async def test_a_reset_confirms_an_unconfirmed_address_unless_a_provider_is_linked(db) -> None:
    mailbox = await set_up_email(db)
    user = await _register(db)
    await mailbox.deliver(db)
    await _forgot(db)
    [message] = await mailbox.deliver(db)
    await reset_password(
        PasswordResetRequest(token=link_token(message), password=NEW_PASSWORD), make_request(), db
    )
    assert user.email_verified_at is not None

    # Whoever signed up with someone else's address could have linked their own sign-in.
    squatted = await _register(db, "victim@example.test")
    db.add(Identity(user_id=squatted.id, provider="discord", provider_subject="attacker"))
    await db.commit()
    await mailbox.deliver(db)
    await _forgot(db, "victim@example.test")
    assert await mailbox.deliver(db) == []


@pytest.mark.asyncio
async def test_a_new_address_is_used_once_confirmed(db) -> None:
    mailbox = await set_up_email(db)
    user = await _verified(db, mailbox)
    _, session = await AuthService.issue_session(db, user=user)
    session.sudo_expires_at = datetime.now(UTC) + timedelta(minutes=5)

    response = await update_current_user(
        UserUpdateRequest(email="new@example.test"), session, user, db
    )
    assert response.email == ADDRESS and response.pending_email == "new@example.test"
    await mailbox.deliver(db)
    [confirmation] = mailbox.to("new@example.test")
    warning = mailbox.to(ADDRESS)[-1]
    assert "new@example.test" not in warning.text and "n••@example.test" in warning.text

    token = EmailTokenRequest(token=link_token(confirmation))
    confirmed = await verify_email(token, make_request(), db)
    assert confirmed.changed and user.email == "new@example.test"
    [notice] = await mailbox.deliver(db)
    assert notice.to_address == ADDRESS and "changed" in notice.subject


@pytest.mark.asyncio
async def test_a_pending_change_can_be_cancelled_and_never_takes_a_used_address(db) -> None:
    mailbox = await set_up_email(db)
    user = await _verified(db, mailbox)
    _, session = await AuthService.issue_session(db, user=user)
    session.sudo_expires_at = datetime.now(UTC) + timedelta(minutes=5)

    async def ask() -> EmailTokenRequest:
        await update_current_user(UserUpdateRequest(email="new@example.test"), session, user, db)
        await mailbox.deliver(db)
        return EmailTokenRequest(token=link_token(mailbox.to("new@example.test")[-1]))

    token = await ask()
    await account.cancel_pending_email(user, db)
    assert await _status(verify_email(token, make_request(), db)) == 400

    token = await ask()
    db.add(User(username="faster", display_name="Faster", email="new@example.test"))
    await db.commit()
    assert await _status(verify_email(token, make_request(), db)) == 409
    assert user.email == ADDRESS


@pytest.mark.asyncio
async def test_a_reset_and_signing_out_drop_a_requested_address(client, db) -> None:
    mailbox = await set_up_email(db)
    user = await _verified(db, mailbox)

    async def ask() -> EmailTokenRequest:
        session = await sign_in(client, db, user, sudo=True)
        await update_current_user(UserUpdateRequest(email="new@example.test"), session, user, db)
        await mailbox.deliver(db)
        return EmailTokenRequest(token=link_token(mailbox.to("new@example.test")[-1]))

    token = await ask()
    await _forgot(db)
    [message] = await mailbox.deliver(db)
    await reset_password(
        PasswordResetRequest(token=link_token(message), password=NEW_PASSWORD), make_request(), db
    )
    assert await _status(verify_email(token, make_request(), db)) == 400

    token = await ask()
    assert (await client.delete("/api/v1/users/me/sessions")).status_code == 204
    assert await _status(verify_email(token, make_request(), db)) == 400
    assert user.email == ADDRESS


@pytest.mark.asyncio
async def test_a_reset_that_confirms_the_address_removes_every_other_way_in(db) -> None:
    mailbox = await set_up_email(db)
    user = await _register(db)
    await mailbox.deliver(db)
    await _forgot(db)
    [message] = await mailbox.deliver(db)
    # Added by whoever signed up with the address, before its owner used the link.
    user.totp_enabled, user.totp_secret = True, "secret"
    db.add_all(
        [
            Passkey(user_id=user.id, credential_id="id", public_key="key", rp_id="x", name="Phone"),
            Identity(user_id=user.id, provider="discord", provider_subject="attacker"),
            RecoveryCode(user_id=user.id, code_hash="hash"),
        ]
    )
    await db.commit()
    await reset_password(
        PasswordResetRequest(token=link_token(message), password=NEW_PASSWORD), make_request(), db
    )
    await db.refresh(user)
    assert not user.totp_enabled and user.totp_secret is None
    for model in (Passkey, Identity, RecoveryCode):
        assert (await db.scalars(select(model))).all() == [], model


@pytest.mark.asyncio
async def test_recovery_codes_replace_the_authenticator_once_each(db) -> None:
    mailbox = await set_up_email(db)
    user = await _verified(db, mailbox)
    credentials = CredentialsRequest(identifier=ADDRESS, password=PASSWORD)
    secret = (await setup_mfa(credentials, make_request(), db))["setupSecret"]

    async def verify(**factor: str) -> dict:
        payload = MfaRequest(identifier=ADDRESS, password=PASSWORD, **factor)
        return await verify_mfa(payload, make_request(), Response(), db)

    # Setup has to prove the authenticator itself.
    assert await _status(verify(recovery_code="aaaaa-aaaaa")) == 401
    codes = (await verify(code=totp_code(secret)))["recoveryCodes"]
    assert len(set(codes)) == 10
    stored = list(await db.scalars(select(RecoveryCode.code_hash)))
    assert not set(stored) & set(codes)

    typed = codes[0].upper().replace("-", " ")
    assert (await verify(recovery_code=typed))["authenticated"]
    assert await _status(verify(recovery_code=codes[0])) == 401
    assert (await account.recovery_codes_status(user, db)).remaining == 9
    await mailbox.deliver(db)
    assert "You have 9 left" in mailbox.to(ADDRESS)[-1].text

    fresh = (await account.regenerate_recovery_codes(user, db)).codes
    assert await _status(verify(recovery_code=codes[1])) == 401
    assert (await verify(recovery_code=fresh[0]))["authenticated"]


@pytest.mark.asyncio
async def test_provider_accounts_confirm_by_email_and_can_add_a_password(db) -> None:
    mailbox = await set_up_email(db)
    user = User(
        username="oauth",
        display_name="OAuth",
        email="oauth@example.test",
        email_verified_at=datetime.now(UTC),
    )
    db.add(user)
    await db.flush()
    _, session = await AuthService.issue_session(db, user=user)

    sent = await send_sudo_email_code(session, db)
    assert sent.email == "o••••@example.test"
    [message] = await mailbox.deliver(db)
    code = message.subject.rsplit(" ", 1)[-1]
    wrong = "000000" if code != "000000" else "111111"
    assert await _status(enter_sudo_mode(SudoRequest(email_code=wrong), session, db)) == 401
    granted = await enter_sudo_mode(SudoRequest(email_code=code), session, db)
    assert granted.active and not granted.password_required
    # Spent.
    assert await _status(enter_sudo_mode(SudoRequest(email_code=code), session, db)) == 401

    payload = PasswordSetupRequest(new_password=NEW_PASSWORD)
    await account.set_first_password(payload, session, user, db)
    assert user.password_hash
    assert await _status(account.set_first_password(payload, session, user, db)) == 409


@pytest.mark.asyncio
async def test_an_emailed_code_survives_the_step_that_asks_for_the_authenticator(db) -> None:
    mailbox = await set_up_email(db)
    user = await _verified(db, mailbox)
    credentials = CredentialsRequest(identifier=ADDRESS, password=PASSWORD)
    secret = (await setup_mfa(credentials, make_request(), db))["setupSecret"]
    await verify_mfa(
        MfaRequest(identifier=ADDRESS, password=PASSWORD, code=totp_code(secret)),
        make_request(),
        Response(),
        db,
    )
    _, session = await AuthService.issue_session(db, user=user)
    await mailbox.deliver(db)
    await send_sudo_email_code(session, db)
    [message] = await mailbox.deliver(db)
    code = message.subject.rsplit(" ", 1)[-1]

    step_one = await enter_sudo_mode(SudoRequest(email_code=code), session, db)
    assert not step_one.active and step_one.mfa_required
    step_two = SudoRequest(email_code=code, code=totp_code(secret, steps=1))
    assert (await enter_sudo_mode(step_two, session, db)).active


@pytest.mark.asyncio
async def test_sign_ins_from_a_new_device_are_reported(db) -> None:
    mailbox = await set_up_email(db)
    await _verified(db, mailbox)
    credentials = CredentialsRequest(identifier=ADDRESS, password=PASSWORD)
    await login(credentials, make_request(), Response(), db)
    assert await mailbox.deliver(db) == []  # the browser that signed up

    firefox = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0"
    await login(credentials, make_request(user_agent=firefox), Response(), db)
    [alert] = await mailbox.deliver(db)
    assert "Firefox on Windows" in alert.text and "203.0.113.9" in alert.text
    assert alert.headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    await login(credentials, make_request(user_agent=firefox), Response(), db)
    assert await mailbox.deliver(db) == []


@pytest.mark.asyncio
async def test_everything_still_works_without_email(db) -> None:
    user = await _register(db)
    await _forgot(db)
    assert await templates(db) == []
    _, session = await AuthService.issue_session(db, user=user)
    assert await _status(send_sudo_email_code(session, db)) == 409
    assert (await enter_sudo_mode(SudoRequest(password=PASSWORD), session, db)).active
    changed = await update_current_user(
        UserUpdateRequest(email="new@example.test"), session, user, db
    )
    assert changed.email == "new@example.test" and not changed.email_verified
