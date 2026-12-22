"""``/auth``: sign-in, sign-up, two-factor, Sudo Mode, provider sign-in and app authorization.

common.py    cookies, origins and the session issued at sign-in
apps.py      first-party app authorization (PKCE), tokens, refresh, grants
local.py     email/password sign-up and sign-in, two-factor steps
recovery.py  forgotten passwords, email verification
session.py   session status, CSRF tokens, sign-out
sudo.py      Sudo Mode (re-confirming identity before sensitive actions)
passkeys.py  passkeys: sign-in, Sudo Mode, adding and removing them
oauth.py     Google / GitHub / Discord / Microsoft sign-in and identity linking
"""

from fastapi import APIRouter

from app.api.v1.endpoints.auth import apps, local, oauth, passkeys, recovery, session, sudo
from app.api.v1.endpoints.auth.apps import (
    authorization_details,
    authorize_application,
    authorized_user_info,
    exchange_authorization_code,
    list_app_grants,
    oauth_providers,
    refresh_application_token,
    revoke_app_grant,
)
from app.api.v1.endpoints.auth.common import (
    AppAuthorizationRequest,
    AppRefreshRequest,
    AppTokenRequest,
    _mfa_challenge_return_url,
    _request_origin,
    clear_auth_cookies,
)
from app.api.v1.endpoints.auth.local import (
    login,
    register,
    setup_mfa,
    setup_mfa_challenge,
    verify_mfa,
    verify_mfa_challenge,
)
from app.api.v1.endpoints.auth.oauth import oauth_callback, oauth_start
from app.api.v1.endpoints.auth.recovery import (
    check_password_reset,
    forgot_password,
    reset_password,
    verify_email,
)
from app.api.v1.endpoints.auth.session import (
    current_user,
    get_session_status,
    issue_csrf_token,
    logout,
)
from app.api.v1.endpoints.auth.sudo import (
    enter_sudo_mode,
    exit_sudo_mode,
    get_sudo_status,
    send_sudo_email_code,
)

router = APIRouter(prefix="/auth", tags=["auth"])
for module in (apps, local, passkeys, recovery, session, sudo, oauth):
    router.include_router(module.router)

__all__ = [
    "AppAuthorizationRequest",
    "AppRefreshRequest",
    "AppTokenRequest",
    "_mfa_challenge_return_url",
    "_request_origin",
    "authorization_details",
    "authorize_application",
    "authorized_user_info",
    "check_password_reset",
    "clear_auth_cookies",
    "current_user",
    "enter_sudo_mode",
    "exchange_authorization_code",
    "exit_sudo_mode",
    "forgot_password",
    "get_session_status",
    "get_sudo_status",
    "issue_csrf_token",
    "list_app_grants",
    "login",
    "logout",
    "oauth_callback",
    "oauth_providers",
    "oauth_start",
    "refresh_application_token",
    "register",
    "reset_password",
    "revoke_app_grant",
    "router",
    "send_sudo_email_code",
    "setup_mfa",
    "setup_mfa_challenge",
    "verify_email",
    "verify_mfa",
    "verify_mfa_challenge",
]
