"""The backend application registry must match the frontend one (apps.json)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.core.config import APP_CALLBACKS, APPLICATIONS, CORS_ORIGINS

REGISTRY = Path(__file__).resolve().parents[3] / "packages" / "api-client" / "src" / "apps.json"


@pytest.mark.skipif(not REGISTRY.is_file(), reason="frontend registry not present (API image)")
def test_backend_applications_match_the_frontend_registry() -> None:
    apps = {app["id"]: app for app in json.loads(REGISTRY.read_text(encoding="utf-8"))["apps"]}
    assert set(apps) == set(APPLICATIONS)
    for app_id, app in apps.items():
        backend = APPLICATIONS[app_id]
        assert backend.name == app["name"], app_id
        assert backend.origin == app["origin"], app_id
        assert backend.local_port == app["localPort"], app_id
        assert backend.oauth_client == app["oauthClient"], app_id


def test_every_origin_is_production_or_local() -> None:
    for origin in CORS_ORIGINS:
        assert origin.startswith("https://") or origin.startswith("http://localhost:")
    assert "vigilclient" in APP_CALLBACKS
    assert "account" not in APP_CALLBACKS  # the identity provider is not an OAuth client
