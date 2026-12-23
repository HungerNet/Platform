import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import settings
from app.db import models  # noqa: F401
from app.db.base import Base
from app.db.models import User
from app.schemas.auth import RegisterRequest
from app.services.auth_service import AuthService
from app.services.username_service import (
    ensure_can_rename,
    generate_username,
    slugify_username,
    unique_username,
)

PASSWORD = "cobalt river lantern! 82"


async def _session_factory():
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    return engine, async_sessionmaker(engine, expire_on_commit=False)


def test_slugify_display_names() -> None:
    assert slugify_username("John Smith") == "johnsmith"
    assert slugify_username("CoolPlayer") == "coolplayer"
    assert slugify_username("My User1") == "myuser1"
    assert slugify_username("✨Epic-Gamer✨") == "epic_gamer"
    assert slugify_username("Zoë Ångström") == "zoeangstrom"
    assert slugify_username("\U0001f680\U0001f680") == "user"


def test_register_request_has_no_username_field() -> None:
    assert "username" not in RegisterRequest.model_fields
    payload = RegisterRequest(
        email="A@Example.test", display_name="  John Smith ", password=PASSWORD, accept_terms=True
    )
    assert payload.display_name == "  John Smith "  # display names keep their spacing


def test_register_request_reports_field_validation_errors() -> None:
    with pytest.raises(ValidationError) as error:
        RegisterRequest(email="invalid", display_name="", password="short")

    fields = {issue["loc"][0]: issue["msg"] for issue in error.value.errors()}
    assert fields["email"] == "Value error, Enter a valid email address"
    assert fields["display_name"] == "Value error, Display name cannot be empty"
    assert fields["password"] == "Value error, Password must be at least 12 characters"
    assert fields["accept_terms"] == (
        "Value error, Agree to the terms of service to create an account"
    )


@pytest.mark.asyncio
async def test_signup_generates_numeric_suffixes_for_collisions() -> None:
    engine, session_factory = await _session_factory()
    async with session_factory() as db:
        users = [
            await AuthService.register_local_user(
                db, email=f"john{index}@example.test", display_name="John Smith", password=PASSWORD
            )
            for index in range(3)
        ]
        assert [user.username for user in users] == ["johnsmith", "johnsmith2", "johnsmith3"]
        assert all(user.display_name == "John Smith" for user in users)
    await engine.dispose()


@pytest.mark.asyncio
async def test_unique_username_fills_gaps_and_ignores_own_account() -> None:
    engine, session_factory = await _session_factory()
    async with session_factory() as db:
        owner = User(username="taken", display_name="Owner")
        db.add_all([owner, User(username="taken3", display_name="Three")])
        await db.flush()
        assert await unique_username(db, "taken") == "taken2"
        assert await unique_username(db, "taken", exclude_user_id=owner.id) == "taken"
        assert await unique_username(db, "fresh") == "fresh"
        with pytest.raises(ValueError):
            await unique_username(db, "Bad Name")
    await engine.dispose()


@pytest.mark.asyncio
async def test_long_usernames_are_trimmed_before_suffixing() -> None:
    engine, session_factory = await _session_factory()
    async with session_factory() as db:
        long_name = "a" * 64
        db.add(User(username=long_name, display_name="Long"))
        await db.flush()
        generated = await unique_username(db, long_name)
        assert generated == "a" * 63 + "2"
        assert len(generated) == 64
    await engine.dispose()


@pytest.mark.asyncio
async def test_underscores_are_literal_when_matching_existing_names() -> None:
    engine, session_factory = await _session_factory()
    async with session_factory() as db:
        db.add(User(username="teamxfoo", display_name="Team X Foo"))
        await db.flush()
        assert await generate_username(db, "Team_Foo") == "team_foo"
    await engine.dispose()


@pytest.mark.asyncio
async def test_every_new_account_records_the_terms_it_accepted() -> None:
    from app.core.legal import TERMS_VERSION
    from app.integrations.oauth import OAuthIdentity

    engine, session_factory = await _session_factory()
    async with session_factory() as db:
        local = await AuthService.register_local_user(
            db, email="local@example.test", display_name="Local", password=PASSWORD
        )
        provider = await AuthService.resolve_identity(
            db,
            provider="github",
            identity_data=OAuthIdentity(
                provider_subject="12345",
                username="octo",
                display_name="Octo",
                email="octo@example.test",
                email_verified=True,
                avatar_url=None,
            ),
        )
        for user in (local, provider):
            assert user.terms_version == TERMS_VERSION
            assert user.terms_accepted_at is not None
    await engine.dispose()


@pytest.mark.asyncio
async def test_the_superusers_name_is_reserved(db, monkeypatch) -> None:
    monkeypatch.setattr(settings, "superuser_username", "Boss")
    assert await unique_username(db, "boss") == "boss2"
    assert await unique_username(db, "boss", reserved=True) == "boss"
    root = User(username="boss", display_name="Boss", is_superuser=True)
    with pytest.raises(HTTPException) as error:
        ensure_can_rename(root)
    assert error.value.status_code == 409
    ensure_can_rename(User(username="other", display_name="Other", is_superuser=True))
