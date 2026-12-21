from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.api.v1.endpoints import users
from app.core.legal import PRIVACY_VERSION, TERMS_VERSION
from app.db.models import AuditEvent, User
from app.schemas.user import LegalAcceptRequest


@pytest.mark.asyncio
async def test_existing_accounts_are_asked_and_can_accept(db) -> None:
    user = User(username="veteran", display_name="Veteran")
    db.add(user)
    await db.commit()

    status = await users.legal_status(user)
    assert status.needs_terms and status.needs_privacy
    assert status.accepted_terms_version is None

    with pytest.raises(HTTPException) as error:
        await users.accept_legal(LegalAcceptRequest(), user, db)
    assert error.value.status_code == 422
    # A page showing older text can't accept it on the person's behalf.
    with pytest.raises(HTTPException) as error:
        await users.accept_legal(LegalAcceptRequest(terms_version="2000-01-01"), user, db)
    assert error.value.status_code == 409

    # The privacy notice alone doesn't count as accepting the terms.
    status = await users.accept_legal(LegalAcceptRequest(privacy_version=PRIVACY_VERSION), user, db)
    assert not status.needs_privacy and status.needs_terms

    status = await users.accept_legal(LegalAcceptRequest(terms_version=TERMS_VERSION), user, db)
    assert not status.needs_terms
    assert status.accepted_terms_version == TERMS_VERSION
    assert status.terms_accepted_at is not None
    events = (await db.scalars(select(AuditEvent.action))).all()
    assert events == ["user.terms_accepted"]


@pytest.mark.asyncio
async def test_a_new_version_asks_again(db, monkeypatch) -> None:
    user = User(
        username="current",
        display_name="Current",
        terms_version=TERMS_VERSION,
        privacy_version=PRIVACY_VERSION,
    )
    db.add(user)
    await db.commit()
    assert not (await users.legal_status(user)).needs_terms

    monkeypatch.setattr(users, "TERMS_VERSION", "2099-01-01")
    status = await users.legal_status(user)
    assert status.needs_terms and not status.needs_privacy
    assert status.terms_version == "2099-01-01"
