from collections.abc import Collection
from dataclasses import dataclass
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

SameSite = Literal["lax", "strict", "none"]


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

    def origins(self, *, local: bool) -> tuple[str, ...]:
        """Where the app runs. ``local`` adds its development server."""
        return (self.origin, f"http://localhost:{self.local_port}") if local else (self.origin,)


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
APP_NAMES: dict[str, str] = {
    client_id: app.name for client_id, app in APPLICATIONS.items() if app.oauth_client
}
APP_ORIGINS: dict[str, str] = {client_id: app.origin for client_id, app in APPLICATIONS.items()}

# The API as the internet reaches it (links in emails, OAuth callbacks).
PUBLIC_API_URL = "https://api.hungernet.dev/api/v1"
OAUTH_CALLBACK_ENDPOINT = PUBLIC_API_URL
NORMAL_SHARED_COOKIE_DOMAIN = ".hungernet.dev"
API_ROUTE_PREFIX = "/api/v1"


def shared_cookie_domain(origin: str | None) -> str | None:
    """Cookie domain for platform cookies: ``.hungernet.dev``, host-only for local dev."""
    if origin and urlsplit(origin).hostname in {"localhost", "127.0.0.1"}:
        return None
    return NORMAL_SHARED_COOKIE_DOMAIN


def is_allowed_origin(origin: str, allowed_origins: Collection[str]) -> bool:
    return origin in allowed_origins


def _split_keys(value: SecretStr | None) -> list[str]:
    return (
        [key.strip() for key in value.get_secret_value().split(",") if key.strip()] if value else []
    )


class Settings(BaseSettings):
    app_name: str = "HungerNet Platform API"
    database_url: str = (
        "postgresql+asyncpg://hungernet:local-development-only@localhost:5432/hungernet"
    )
    # Signs sessions and, unless ``encryption_key`` is set, encrypts stored secrets.
    jwt_secret: str = ""
    # Former JWT_SECRETs, comma-separated: they still read what was stored with them (encrypted
    # secrets, recovery codes). They never accept a session.
    jwt_secret_previous: SecretStr | None = None
    # Encrypts stored secrets (authenticators, provider and email credentials), so JWT_SECRET
    # can be replaced on its own. Former ones go in ``encryption_key_previous``.
    encryption_key: SecretStr | None = None
    encryption_key_previous: SecretStr | None = None
    # Let the sites' development servers (http://localhost:...) sign in. Never in production.
    allow_local_origins: bool = False
    jwt_algorithm: str = "HS256"
    access_token_expiry_minutes: int = Field(default=15, ge=1, le=60)
    session_expiry_days: int = Field(default=90, ge=1, le=365)
    # A session nobody used for this long has ended, whatever its expiry says.
    session_idle_days: int = Field(default=30, ge=1, le=365)
    # Sessions of accounts that must use two-factor (administrators) end sooner.
    privileged_session_days: int = Field(default=7, ge=1, le=365)
    sudo_window_minutes: int = Field(default=5, ge=1, le=60)
    # Days the activity log is kept; 0 keeps it for good. The privacy policy has to match.
    audit_retention_days: int = Field(default=0, ge=0, le=3650)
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
    session_cookie_same_site: SameSite = "lax"
    redis_url: str = "redis://redis:6379/0"
    rate_limit_enabled: bool = True
    # Per-IP sliding windows (see app/core/middleware.py for which routes use which limit).
    rate_limit_requests: int = Field(default=60, ge=1)
    rate_limit_auth_requests: int = Field(default=20, ge=1)
    rate_limit_strict_requests: int = Field(default=5, ge=1)
    # What one account's pictures may take up, those of the projects it owns included.
    media_quota_mb: int = Field(default=500, ge=10)
    # Everything without a limit of its own: changes, and reading.
    rate_limit_write_requests: int = Field(default=120, ge=1)
    rate_limit_read_requests: int = Field(default=600, ge=1)
    rate_limit_window_seconds: int = Field(default=60, ge=1)
    # Per-account protection for passwords and codes (app/services/throttle.py): this many
    # failures inside the window locks the account's sign-in for ``lockout_base_seconds``,
    # doubling with each further failure up to ``lockout_max_seconds``.
    auth_failure_limit: int = Field(default=5, ge=1, le=100)
    auth_failure_window_seconds: int = Field(default=900, ge=60)
    lockout_base_seconds: int = Field(default=60, ge=1)
    lockout_max_seconds: int = Field(default=900, ge=1)
    # Who may tell the API the visitor's address (X-Forwarded-For / CF-Connecting-IP): a comma
    # list of CIDRs and the keywords ``cloudflare``, ``private``, ``loopback`` or ``none``.
    # Never ``*``: that let anyone pick their own address and dodge rate limits.
    trusted_proxies: str = "loopback"
    # Shared with the frontend Workers (their API_PROXY_SECRET): with it, the Workers' own
    # client-address header is trusted and nothing else from a Workers address is.
    proxy_shared_secret: SecretStr | None = None
    avatar_storage_dir: Path = Path("media")
    avatar_public_base_url: str = "https://api.hungernet.dev"
    # The Account app, for links in emails (password reset, verification, unsubscribe).
    account_url: str = APPLICATIONS["account"].origin
    # Email (app/services/email). Credentials and senders are configured in the admin app;
    # these only switch delivery on or off and, for development, drop mail into a folder.
    email_enabled: bool = True
    email_worker_enabled: bool = True
    email_dev_drop_dir: Path | None = None
    # Read-only GitHub token for importing releases: raises GitHub's limit from 60 requests an
    # hour to 5,000. Public repositories need no scopes.
    github_token: SecretStr | None = None
    # Measure Minecraft servers' player counts and uptime (app/services/minecraft/monitor.py).
    minecraft_monitor_enabled: bool = True
    # Error tracking (app/services/error_tracking.py).
    error_tracking_enabled: bool = True
    client_error_reports_enabled: bool = True
    release: str | None = None
    # Backups (app/services/backup). Off unless enabled; uploads when a bucket is configured.
    backup_enabled: bool = False
    backup_interval_hours: int = Field(default=24, ge=1, le=24 * 30)
    backup_dir: Path = Path("backups")
    backup_keep_local: int = Field(default=3, ge=0, le=100)
    backup_retention_days: int = Field(default=30, ge=1, le=3650)
    backup_encryption_key: SecretStr | None = None
    backup_s3_endpoint: str | None = None
    backup_s3_bucket: str | None = None
    backup_s3_region: str = "auto"
    backup_s3_access_key_id: str | None = None
    backup_s3_secret_access_key: SecretStr | None = None
    backup_s3_prefix: str = "hungernet/"
    log_level: str = "INFO"
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env",
        env_file_encoding="utf-8",
        # Panels and Compose pass unset options as empty strings.
        env_ignore_empty=True,
        extra="ignore",
    )

    @field_validator("session_cookie_same_site", mode="before")
    @classmethod
    def lower_same_site(cls, value: object) -> object:
        return value.lower() if isinstance(value, str) else value

    @model_validator(mode="after")
    def require_production_security(self) -> "Settings":
        if len(self.jwt_secret) < 32:
            raise ValueError("JWT_SECRET must be a unique secret of at least 32 characters")
        if self.jwt_secret.startswith("replace-with"):
            raise ValueError("JWT_SECRET is still the example value: generate one of your own")
        for name in ("jwt_secret_previous", "encryption_key", "encryption_key_previous"):
            if any(len(key) < 32 for key in _split_keys(getattr(self, name))):
                raise ValueError(f"{name.upper()} must have at least 32 characters")
        if not self.session_cookie_secure:
            raise ValueError("SESSION_COOKIE_SECURE must be true")
        if "*" in self.trusted_proxies:
            raise ValueError(
                "TRUSTED_PROXIES must list proxy addresses (e.g. cloudflare, private), not *"
            )
        if (
            self.proxy_shared_secret is not None
            and len(self.proxy_shared_secret.get_secret_value()) < 32
        ):
            raise ValueError("PROXY_SHARED_SECRET must be at least 32 characters")
        if (
            self.backup_encryption_key is not None
            and len(self.backup_encryption_key.get_secret_value()) < 32
        ):
            raise ValueError("BACKUP_ENCRYPTION_KEY must be at least 32 characters")
        return self

    @property
    def previous_jwt_secrets(self) -> list[str]:
        return _split_keys(self.jwt_secret_previous)

    @property
    def encryption_keys(self) -> list[str]:
        """The key that encrypts, then its predecessors. Empty: ``jwt_secret`` does it."""
        return _split_keys(self.encryption_key) + _split_keys(self.encryption_key_previous)


settings = Settings()

LOCAL_ORIGINS = settings.allow_local_origins
APP_CALLBACKS: dict[str, list[str]] = {
    client_id: [f"{origin}/auth/callback" for origin in app.origins(local=LOCAL_ORIGINS)]
    for client_id, app in APPLICATIONS.items()
    if app.oauth_client
}
# Which app a request's Origin belongs to (app/core/deps.py).
APP_BY_ORIGIN: dict[str, str] = {
    origin: client_id
    for client_id, app in APPLICATIONS.items()
    for origin in app.origins(local=LOCAL_ORIGINS)
}
CORS_ORIGINS = tuple(APP_BY_ORIGIN)
ACCOUNT_ORIGINS = APPLICATIONS["account"].origins(local=LOCAL_ORIGINS)
RETURN_ORIGINS = CORS_ORIGINS


def app_csrf_cookie_name(client_id: str) -> str:
    return f"{settings.csrf_cookie_name}_{client_id}"
