from __future__ import annotations

import pytest
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.security import hash_password, verify_password
from app.db.models import User
from app.services.bootstrap import SuperuserConfig, UsernameTakenError, ensure_superuser
from app.services.permission_service import PERMISSION_REGISTRY, PermissionService

PASSWORD = "cobalt river lantern! 82"


@pytest.mark.asyncio
async def test_superuser_is_created_once_and_never_overwritten(db) -> None:
    config = SuperuserConfig(username="hungernet", display_name="HungerNet", password=PASSWORD)
    user, created = await ensure_superuser(db, config)
    await db.commit()
    assert created and user is not None
    assert user.username == "hungernet" and user.display_name == "HungerNet"
    assert user.is_superuser and not user.totp_enabled
    assert verify_password(PASSWORD, user.password_hash)

    stored = await db.scalar(
        select(User)
        .where(User.username == "hungernet")
        .options(selectinload(User.roles), selectinload(User.permissions))
    )
    assert [role.key for role in stored.roles] == ["superuser"]
    assert set(PermissionService.effective_permissions(stored)) == PERMISSION_REGISTRY

    stored.password_hash = hash_password("a different pass phrase!")
    await db.commit()
    again, created_again = await ensure_superuser(
        db, SuperuserConfig(username="hungernet", display_name="HungerNet HQ", password=PASSWORD)
    )
    await db.commit()
    assert not created_again
    assert again.id == user.id and again.display_name == "HungerNet HQ"
    assert verify_password("a different pass phrase!", again.password_hash)


@pytest.mark.asyncio
async def test_somebody_elses_account_is_never_made_the_superuser(db) -> None:
    db.add(User(username="hungernet", display_name="Somebody"))
    await db.commit()
    with pytest.raises(UsernameTakenError):
        await ensure_superuser(
            db, SuperuserConfig(username="hungernet", display_name="HungerNet", password=PASSWORD)
        )
    await db.rollback()
    somebody = await db.scalar(select(User).where(User.username == "hungernet"))
    assert not somebody.is_superuser and somebody.display_name == "Somebody"


@pytest.mark.asyncio
async def test_superuser_is_not_created_without_password(db) -> None:
    user, created = await ensure_superuser(
        db, SuperuserConfig(username="hungernet", display_name="HungerNet", password=None)
    )
    assert user is None and not created
