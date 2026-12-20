from collections.abc import Collection
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


@dataclass(frozen=True)
class ApplicationDefinition:
    """A first-party HungerNet application.

    ``oauth_client`` apps can request account authorization (PKCE) and receive app-scoped
    profile tokens. The account app itself is the identity provider, not a client.
    """

    name: str
    origin: str
    local_port: int
    oauth_client: bool = True

    @property
    def callbacks(self) -> tuple[str, ...]:
        if not self.oauth_client:
            return ()
        return (
            f"{self.origin}/auth/callback",
            f"http://localhost:{self.local_port}/auth/callback",
        )

    @property
    def origins(self) -> tuple[str, ...]:
        return (self.origin, f"http://localhost:{self.local_port}")


# Single source of truth on the backend for first-party applications. It mirrors
# packages/api-client/src/apps.json (the frontend registry); app/tests/test_app_registry.py
# fails if the two disagree. Adding an app: add it to apps.json and here.
APPLICATIONS: dict[str, ApplicationDefinition] = {
    "account": ApplicationDefinition(
        name="HungerNet Account",
        origin="https://account.hungernet.dev",
        local_port=4174,
        oauth_client=False,
    ),
    "admin": ApplicationDefinition(
        name="HungerNet Admin", origin="https://admin.hungernet.dev", local_port=4173
    ),
    "hungernet": ApplicationDefinition(
        name="HungerNet", origin="https://hungernet.dev", local_port=4181
    ),
    "hungersmp": ApplicationDefinition(
        name="Hunger SMP", origin="https://hungersmp.com", local_port=4182
    ),
    "ifamished": ApplicationDefinition(
        name="iFamished", origin="https://ifamished.com", local_port=4180
    ),
    "optifineforfabric": ApplicationDefinition(
        name="OptiFine for Fabric", origin="https://optifineforfabric.com", local_port=4183
    ),
    "vigilclient": ApplicationDefinition(
        name="Vigil", origin="https://vigilclient.com", local_port=4184
    ),
}
APP_CALLBACKS: dict[str, list[str]] = {
    client_id: list(app.callbacks) for client_id, app in APPLICATIONS.items() if app.oauth_client
}
APP_NAMES: dict[str, str] = {
    client_id: app.name for client_id, app in APPLICATIONS.items() if app.oauth_client
}
APP_ORIGINS: dict[str, str] = {client_id: app.origin for client_id, app in APPLICATIONS.items()}

NORMAL_ALLOWED_ORIGINS = tuple(app.origin for app in APPLICATIONS.values())
LOCAL_DEV_ALLOWED_ORIGINS = tuple(
    f"http://localhost:{app.local_port}" for app in APPLICATIONS.values()
)
CORS_ORIGINS = NORMAL_ALLOWED_ORIGINS + LOCAL_DEV_ALLOWED_ORIGINS
ACCOUNT_ORIGINS = APPLICATIONS["account"].origins
RETURN_ORIGINS = CORS_ORIGINS
OAUTH_CALLBACK_ENDPOINT = "https://api.hungernet.dev/api/v1"
NORMAL_SHARED_COOKIE_DOMAIN = ".hungernet.dev"
API_ROUTE_PREFIX = "/api/v1"


def shared_cookie_domain(origin: str | None) -> str | None:
    """Cookie domain for platform cookies: ``.hungernet.dev``, host-only for local dev."""
    if origin and urlsplit(origin).hostname in {"localhost", "127.0.0.1"}:
        return None
    return NORMAL_SHARED_COOKIE_DOMAIN


def is_allowed_origin(origin: str, allowed_origins: Collection[str]) -> bool:
    return origin in allowed_origins


class Settings(BaseSettings):
    app_name: str = "HungerNet Platform API"
    database_url: str = (
        "postgresql+asyncpg://hungernet:local-development-only@localhost:5432/hungernet"
    )
    jwt_secret: str = ""
    jwt_algorithm: str = "HS256"
    access_token_expiry_minutes: int = Field(default=15, ge=1, le=60)
    session_expiry_days: int = Field(default=90, ge=1, le=365)
    sudo_window_minutes: int = Field(default=5, ge=1, le=60)
    allowed_oauth_providers: list[str] = Field(
        default_factory=lambda: ["google", "github", "discord", "microsoft"]
    )
    superuser_username: str = "hungernet"
    superuser_displayname: str = "HungerNet"
    superuser_password: SecretStr | None = None
    superuser_bootstrap_enabled: bool = True
    session_cookie_name: str = "hungernet_session"
    csrf_cookie_name: str = "hungernet_csrf"
    session_cookie_secure: bool = True
    session_cookie_same_site: str = "lax"
    redis_url: str = "redis://redis:6379/0"
    rate_limit_enabled: bool = True
    rate_limit_requests: int = 60
    rate_limit_window_seconds: int = 60
    avatar_storage_dir: Path = Path("media")
    avatar_public_base_url: str = "https://api.hungernet.dev"
    log_level: str = "INFO"
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @model_validator(mode="after")
    def require_production_security(self) -> "Settings":
        if len(self.jwt_secret) < 32:
            raise ValueError("JWT_SECRET must be a unique secret of at least 32 characters")
        if not self.session_cookie_secure:
            raise ValueError("SESSION_COOKIE_SECURE must be true")
        if self.session_cookie_same_site.lower() not in {"lax", "strict", "none"}:
            raise ValueError("SESSION_COOKIE_SAME_SITE must be lax, strict, or none")
        if self.session_cookie_same_site.lower() == "none" and not self.session_cookie_secure:
            raise ValueError("SameSite=None cookies require secure transport")
        return self


settings = Settings()


def app_csrf_cookie_name(client_id: str) -> str:
    return f"{settings.csrf_cookie_name}_{client_id}"
