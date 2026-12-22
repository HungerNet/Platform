import json
import re
from pathlib import Path

import pytest

from app.core.config import (
    APP_CALLBACKS,
    CORS_ORIGINS,
    RETURN_ORIGINS,
    Settings,
    is_allowed_origin,
)
from app.core.security import (
    hash_password,
    new_totp_secret,
    validate_password,
    verify_password,
    verify_totp,
)


def test_settings_enforce_production_security_defaults() -> None:
    configured = Settings(
        _env_file=None,
        jwt_secret="production-secret-that-is-long-enough-123456",
    )

    assert configured.session_cookie_secure is True
    assert configured.session_cookie_same_site == "lax"
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(_env_file=None, jwt_secret="")
    with pytest.raises(ValueError, match="SESSION_COOKIE_SECURE"):
        Settings(
            _env_file=None,
            jwt_secret="production-secret-that-is-long-enough-123456",
            session_cookie_secure=False,
        )


def test_environment_example_loads_superuser_values() -> None:
    env_example = Path(__file__).resolve().parents[3] / ".env.example"
    configured = Settings(
        _env_file=env_example,
        jwt_secret="production-secret-that-is-long-enough-123456",
    )

    assert configured.superuser_username == "hungernet"
    assert configured.superuser_displayname == "HungerNet"
    assert (
        configured.superuser_password is None
        or not configured.superuser_password.get_secret_value()
    )
    assert not hasattr(configured, "superuser_id")


@pytest.mark.parametrize(
    ("origin", "expected"),
    [
        ("https://account.hungernet.dev", True),
        ("https://admin.hungernet.dev", True),
        ("https://vigilclient.com", True),
        ("http://localhost:4184", True),
        # The workers.dev preview mode was removed: previews are no longer trusted.
        ("https://account.millered001.workers.dev", False),
        ("https://admin.millered001.workers.dev", False),
        ("https://preview.millered001.workers.dev", False),
        ("https://nested.preview.millered001.workers.dev", False),
        ("http://preview.millered001.workers.dev", False),
        ("https://millered001.workers.dev", False),
        ("https://preview.millered001.workers.dev.attacker.test", False),
        ("https://preview.millered001.workers.dev:8443", False),
    ],
)
def test_origins_must_match_hardcoded_allowlist(origin: str, expected: bool) -> None:
    assert is_allowed_origin(origin, CORS_ORIGINS) is expected


def test_only_production_and_local_hosts_are_hardcoded() -> None:
    assert set(RETURN_ORIGINS) == set(CORS_ORIGINS)
    assert "https://admin.hungernet.dev" in RETURN_ORIGINS
    assert not any("workers.dev" in origin for origin in CORS_ORIGINS)
    assert not any("hacklets" in origin for origin in CORS_ORIGINS)
    assert all(
        "workers.dev" not in callback
        for callbacks in APP_CALLBACKS.values()
        for callback in callbacks
    )


@pytest.mark.asyncio
async def test_account_origin_passes_cors_preflight(client) -> None:
    origin = "https://account.hungernet.dev"
    response = await client.options(
        "/api/v1/auth/session",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin


def test_password_hash_and_totp_validation(production_password_iterations: int) -> None:
    assert production_password_iterations >= 600_000
    password = "cobalt river lantern! 82"
    encoded = hash_password(password)
    assert verify_password(password, encoded)
    assert not verify_password("incorrect", encoded)
    assert validate_password(password) == password
    with pytest.raises(ValueError, match="12 characters"):
        validate_password("short!")
    with pytest.raises(ValueError, match="symbol"):
        validate_password("manycharacters")
    with pytest.raises(ValueError, match="common"):
        validate_password("CorrectHorseBatteryStaple!")
    assert len(new_totp_secret()) == 32
    assert verify_totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "287082", at_time=59)
    assert not verify_totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "000000", at_time=59)


def test_request_origin_falls_back_to_referer_for_same_origin_get() -> None:
    from starlette.requests import Request

    from app.api.v1.endpoints.auth import _request_origin

    def request(headers: list[tuple[bytes, bytes]]) -> Request:
        return Request(
            {"type": "http", "method": "GET", "path": "/", "headers": headers, "query_string": b""}
        )

    assert (
        _request_origin(request([(b"origin", b"https://admin.hungernet.dev")]))
        == "https://admin.hungernet.dev"
    )
    assert (
        _request_origin(request([(b"referer", b"http://localhost:4173/projects?x=1")]))
        == "http://localhost:4173"
    )
    assert _request_origin(request([])) is None


@pytest.mark.asyncio
async def test_csrf_accepts_app_cookie_when_signed_in_through_shared_session() -> None:
    from fastapi import HTTPException
    from starlette.requests import Request

    from app.core.deps import require_csrf

    def request(cookie: str, header: str) -> Request:
        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/v1/admin/projects",
                "query_string": b"",
                "headers": [
                    (b"origin", b"https://admin.hungernet.dev"),
                    (b"cookie", cookie.encode()),
                    (b"x-csrf-token", header.encode()),
                ],
            }
        )

    cookies = "hungernet_session=session-token; hungernet_csrf_admin=app-token"
    assert await require_csrf(request(cookies, "app-token")) is None
    with pytest.raises(HTTPException) as mismatch:
        await require_csrf(request(cookies, "forged"))
    assert mismatch.value.status_code == 403


def test_empty_variables_count_as_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("PROXY_SHARED_SECRET", "BACKUP_ENCRYPTION_KEY", "EMAIL_DEV_DROP_DIR"):
        monkeypatch.setenv(name, "")
    settings = Settings(_env_file=None, jwt_secret="x" * 40)
    assert settings.proxy_shared_secret is None
    assert settings.backup_encryption_key is None
    assert settings.email_dev_drop_dir is None


def test_every_variable_the_panel_and_compose_pass_is_a_setting() -> None:
    root = Path(__file__).resolve().parents[3]
    egg = json.loads((root / "egg/egg-hungernet-backend.json").read_text(encoding="utf-8"))
    install_only = {
        "GIT_ADDRESS",
        "GIT_BRANCH",
        "GIT_USERNAME",
        "GIT_ACCESS_TOKEN",
        "AUTO_UPDATE",
        "SUPERUSER_ROTATE_ON_START",
    }
    compose = (root / "infra/docker-compose.yml").read_text(encoding="utf-8").split("services:")[0]
    names = {item["env_variable"] for item in egg["variables"]} - install_only
    names |= set(re.findall(r"^  ([A-Z0-9_]+):", compose, re.MULTILINE))
    assert {name.lower() for name in names} <= set(Settings.model_fields)
    assert "forwarded-allow-ips" not in json.dumps(egg)
