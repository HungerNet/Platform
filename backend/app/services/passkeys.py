"""Passkeys (WebAuthn): registering one, and proving you hold one.

A passkey counts as two factors: the device that holds it, and the fingerprint, face or PIN
that unlocks it (user verification is always required). So it signs in without an authenticator
code, also for roles that must use two-factor, and confirms Sudo Mode on its own.

Every step starts with a challenge that works once, for five minutes, kept in
``oauth_transactions`` like the other sign-in steps (``provider = "passkey"``).
"""

from __future__ import annotations

import binascii
import json
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import urlsplit

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.core.config import CORS_ORIGINS, NORMAL_SHARED_COOKIE_DOMAIN
from app.core.security import hash_token
from app.db.models import OAuthTransaction, Passkey, User
from app.db.session import lock_row

Purpose = Literal["register", "login", "sudo"]

PLATFORM_RP_ID = NORMAL_SHARED_COOKIE_DOMAIN.lstrip(".")
MAX_PASSKEYS = 20
TOO_MANY = f"An account can have up to {MAX_PASSKEYS} passkeys"
CHALLENGE_LIFETIME = timedelta(minutes=5)
INVALID = "That passkey couldn't be verified. Try again."


def rp_id_for(origin: str | None) -> str:
    """The site a passkey belongs to: shared by hungernet.dev and its subdomains, so the one
    made on account.hungernet.dev also confirms actions on admin.hungernet.dev."""
    host = urlsplit(origin or "").hostname or ""
    if origin in CORS_ORIGINS:
        if host == PLATFORM_RP_ID or host.endswith(f".{PLATFORM_RP_ID}"):
            return PLATFORM_RP_ID
        if host == "localhost":
            return host
    raise HTTPException(status_code=400, detail="Passkeys work on hungernet.dev sites only")


async def list_for(db: AsyncSession, user_id: str) -> list[Passkey]:
    rows = await db.scalars(
        select(Passkey).where(Passkey.user_id == user_id).order_by(Passkey.created_at)
    )
    return list(rows)


async def count_for(db: AsyncSession, user_id: str) -> int:
    count = await db.scalar(
        select(func.count()).select_from(Passkey).where(Passkey.user_id == user_id)
    )
    return count or 0


# Challenges ----------------------------------------------------------------------------------


def _remember(
    db: AsyncSession,
    challenge: bytes,
    purpose: Purpose,
    *,
    user_id: str | None,
    session_id: str | None,
) -> None:
    db.add(
        OAuthTransaction(
            state_hash=hash_token(bytes_to_base64url(challenge)),
            provider="passkey",
            redirect_uri="",
            return_to="",
            code_verifier="",
            nonce="",
            purpose=purpose,
            user_id=user_id,
            session_id=session_id,
            expires_at=datetime.now(UTC) + CHALLENGE_LIFETIME,
        )
    )


async def _spend(
    db: AsyncSession, credential: dict[str, Any], purpose: Purpose, *, session_id: str | None
) -> bytes:
    """The challenge ``credential`` answers, if we issued it for this. It's spent either way."""
    try:
        client_data = json.loads(base64url_to_bytes(str(credential["response"]["clientDataJSON"])))
        challenge = str(client_data["challenge"])
        raw = base64url_to_bytes(challenge)
    except (KeyError, TypeError, ValueError, binascii.Error) as error:
        raise HTTPException(status_code=400, detail=INVALID) from error
    row = await db.scalar(
        select(OAuthTransaction)
        .where(
            OAuthTransaction.state_hash == hash_token(challenge),
            OAuthTransaction.provider == "passkey",
            OAuthTransaction.purpose == purpose,
            OAuthTransaction.consumed_at.is_(None),
            OAuthTransaction.expires_at > datetime.now(UTC),
        )
        .with_for_update()
    )
    if row is None or row.session_id != session_id:
        raise HTTPException(
            status_code=400, detail="That took too long, or was used already. Try again."
        )
    row.consumed_at = datetime.now(UTC)
    await db.commit()
    return raw


def _descriptors(passkeys: list[Passkey]) -> list[PublicKeyCredentialDescriptor]:
    known = {item.value for item in AuthenticatorTransport}
    return [
        PublicKeyCredentialDescriptor(
            id=base64url_to_bytes(passkey.credential_id),
            transports=[AuthenticatorTransport(t) for t in passkey.transports or [] if t in known]
            or None,
        )
        for passkey in passkeys
    ]


# Registering ---------------------------------------------------------------------------------


async def registration_options(
    db: AsyncSession, user: User, *, session_id: str, origin: str | None
) -> dict[str, Any]:
    rp_id = rp_id_for(origin)
    existing = await list_for(db, user.id)
    if len(existing) >= MAX_PASSKEYS:
        raise HTTPException(status_code=409, detail=TOO_MANY)
    options = generate_registration_options(
        rp_id=rp_id,
        rp_name="HungerNet",
        user_id=user.id.encode(),
        user_name=user.email or user.username,
        user_display_name=user.display_name,
        challenge=secrets.token_bytes(32),
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
        exclude_credentials=_descriptors([p for p in existing if p.rp_id == rp_id]),
    )
    _remember(db, options.challenge, "register", user_id=user.id, session_id=session_id)
    await db.commit()
    return json.loads(options_to_json(options))


async def register(
    db: AsyncSession,
    user: User,
    credential: dict[str, Any],
    *,
    name: str,
    session_id: str,
    origin: str | None,
) -> Passkey:
    """Verify a new passkey and add it (the caller commits)."""
    rp_id = rp_id_for(origin)
    challenge = await _spend(db, credential, "register", session_id=session_id)
    try:
        verified = verify_registration_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=rp_id,
            expected_origin=str(origin),
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=400, detail=INVALID) from error
    credential_id = bytes_to_base64url(verified.credential_id)
    if await db.scalar(select(Passkey.id).where(Passkey.credential_id == credential_id)):
        raise HTTPException(status_code=409, detail="That passkey is already registered")
    await lock_row(db, User, user.id)
    if len(await list_for(db, user.id)) >= MAX_PASSKEYS:
        raise HTTPException(status_code=409, detail=TOO_MANY)
    transports = credential["response"].get("transports")
    passkey = Passkey(
        user_id=user.id,
        credential_id=credential_id,
        public_key=bytes_to_base64url(verified.credential_public_key),
        rp_id=rp_id,
        name=name,
        sign_count=verified.sign_count,
        transports=[str(t)[:20] for t in transports][:8] if isinstance(transports, list) else [],
        backed_up=verified.credential_backed_up,
    )
    db.add(passkey)
    await db.flush()
    return passkey


# Proving -------------------------------------------------------------------------------------


async def authentication_options(
    db: AsyncSession,
    purpose: Literal["login", "sudo"],
    *,
    origin: str | None,
    user_id: str | None = None,
    session_id: str | None = None,
) -> dict[str, Any]:
    """Without a ``user_id`` the browser offers whichever accounts it has passkeys for."""
    rp_id = rp_id_for(origin)
    allowed = None
    if user_id is not None:
        allowed = _descriptors([p for p in await list_for(db, user_id) if p.rp_id == rp_id])
        if not allowed:
            raise HTTPException(status_code=409, detail="This account has no passkey yet")
    options = generate_authentication_options(
        rp_id=rp_id,
        challenge=secrets.token_bytes(32),
        allow_credentials=allowed,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    _remember(db, options.challenge, purpose, user_id=user_id, session_id=session_id)
    await db.commit()
    return json.loads(options_to_json(options))


async def authenticate(
    db: AsyncSession,
    credential: dict[str, Any],
    purpose: Literal["login", "sudo"],
    *,
    origin: str | None,
    user_id: str | None = None,
    session_id: str | None = None,
) -> Passkey:
    """The passkey that signed our challenge, or a 401 (the caller commits)."""
    rp_id = rp_id_for(origin)
    challenge = await _spend(db, credential, purpose, session_id=session_id)
    passkey = await db.scalar(
        select(Passkey)
        .where(Passkey.credential_id == str(credential.get("id")), Passkey.rp_id == rp_id)
        .with_for_update()
    )
    if passkey is None or (user_id is not None and passkey.user_id != user_id):
        raise HTTPException(
            status_code=401,
            detail={
                "code": "passkey_unknown",
                "message": "That passkey isn't on this account anymore. Sign in another way.",
            },
        )
    try:
        verified = verify_authentication_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=rp_id,
            expected_origin=str(origin),
            credential_public_key=base64url_to_bytes(passkey.public_key),
            credential_current_sign_count=passkey.sign_count,
            require_user_verification=True,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=401, detail=INVALID) from error
    passkey.sign_count = verified.new_sign_count
    passkey.backed_up = verified.credential_backed_up
    passkey.last_used_at = datetime.now(UTC)
    return passkey
