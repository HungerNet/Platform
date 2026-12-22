from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.auth import clear_auth_cookies
from app.api.v1.endpoints.auth.oauth import PROVIDER_NAMES
from app.core.config import (
    ACCOUNT_ORIGINS,
    API_ROUTE_PREFIX,
    OAUTH_CALLBACK_ENDPOINT,
    RETURN_ORIGINS,
    settings,
    shared_cookie_domain,
)
from app.core.deps import (
    ensure_sudo,
    get_current_session,
    get_current_user,
    get_current_user_id,
    get_db,
    require_csrf,
    require_sudo,
)
from app.core.legal import PRIVACY_VERSION, TERMS_VERSION
from app.core.security import (
    hash_password,
    verify_password,
    verify_session_token,
)
from app.db.models import AuditEvent, Identity, Session, Team, User
from app.integrations.oauth import OAuthProviderError, authorization_url, load_provider_config
from app.schemas.project import ProjectRef
from app.schemas.user import (
    AccountDeleteRequest,
    AccountDeletionPlanResponse,
    AccountDeletionTeam,
    LegalAcceptRequest,
    LegalStatusResponse,
    LinkedIdentityResponse,
    MfaDisableRequest,
    PasswordChangeRequest,
    PresenceHeartbeatRequest,
    PresenceResponse,
    PresenceUpdateRequest,
    ProfileGradient,
    ProfileLink,
    SessionDeviceResponse,
    UserMeResponse,
    UserUpdateRequest,
)
from app.services import account_tokens, mfa_service, notifications, passkeys, throttle
from app.services.account_deletion import DeletionPlan, delete_account, deletion_plan
from app.services.auth_service import AuthFlowError, AuthService
from app.services.email import email_available
from app.services.media_service import MediaKind, delete_image, read_upload, write_image
from app.services.permission_service import requires_mfa
from app.services.presence_service import (
    HEARTBEAT_INTERVAL,
    expire_invisibility,
    presence_for,
)
from app.services.username_service import unique_username

router = APIRouter(prefix="/users", tags=["users"])
logger = logging.getLogger("hungernet.api")
EMAIL_CHANGES_PER_HOUR = 5


def _gradient(user: User) -> ProfileGradient | None:
    if user.profile_gradient_start and user.profile_gradient_end:
        return ProfileGradient(start=user.profile_gradient_start, end=user.profile_gradient_end)
    return None


async def _me(db: AsyncSession, user: User) -> UserMeResponse:
    return UserMeResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        email_verified=user.email_verified_at is not None,
        pending_email=await account_tokens.pending_email_change(db, user),
        email_available=await email_available(db),
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        bio=user.bio,
        profile_visibility=user.profile_visibility,
        profile_background_url=user.profile_background_url,
        profile_gradient=_gradient(user),
        profile_links=[ProfileLink(**link) for link in user.profile_links or []],
        profile_readme=user.profile_readme,
        accent_color=user.accent_color,
        show_starred=user.show_starred,
        show_teams=user.show_teams,
        show_presence=user.show_presence,
        has_password=bool(user.password_hash),
        is_active=user.is_active,
        is_superuser=user.is_superuser,
        totp_enabled=user.totp_enabled,
        mfa_required=requires_mfa(user),
    )


@router.get("/me", response_model=UserMeResponse)
async def read_current_user(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> UserMeResponse:
    return await _me(db, user)


@router.patch("/me", response_model=UserMeResponse, dependencies=[Depends(require_csrf)])
async def update_current_user(
    payload: UserUpdateRequest,
    session: Session = Depends(get_current_session),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserMeResponse:
    updates = payload.model_dump(exclude_unset=True)
    if "username" in updates and updates["username"] != user.username:
        try:
            updates["username"] = await unique_username(
                db, updates["username"], exclude_user_id=user.id
            )
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error

    email_changed = False
    new_email: str | None = None
    if "email" in updates:
        if updates["email"] == user.email:
            updates.pop("email")
        else:
            # Changing the sign-in email is a sensitive action (sudo mode).
            ensure_sudo(session)
            conflict = await db.scalar(
                select(User.id).where(
                    func.lower(User.email) == updates["email"], User.id != user.id
                )
            )
            if conflict:
                raise HTTPException(status_code=409, detail="Email is already in use")
            if await email_available(db):
                # The account switches once the new address is confirmed (auth/recovery.py).
                new_email = updates.pop("email")
                if not await throttle.allow(
                    "email-change", user.id, limit=EMAIL_CHANGES_PER_HOUR, window_seconds=3600
                ):
                    raise throttle.too_many_attempts(
                        await throttle.retry_after("email-change", user.id)
                    )
            else:
                email_changed = True

    removed_background: str | None = None
    if "profile_gradient" in updates:
        gradient = updates.pop("profile_gradient")
        if gradient is None:
            user.profile_gradient_start = user.profile_gradient_end = None
        else:
            user.profile_gradient_start = gradient["start"].lower()
            user.profile_gradient_end = gradient["end"].lower()
            removed_background, user.profile_background_url = user.profile_background_url, None

    for field, value in updates.items():
        setattr(user, field, value)
    if new_email is not None:
        if not await notifications.send_email_change(db, user, new_email):
            raise HTTPException(
                status_code=422, detail="We couldn't send a confirmation to that address"
            )
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                action="user.email_change_requested",
                target_type="user",
                target_id=user.id,
                details="Asked to change the account email address",
            )
        )
    if email_changed:
        user.email_verified_at = None
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                action="user.email_updated",
                target_type="user",
                target_id=user.id,
                details="Account email address updated",
            )
        )
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="Profile value conflicts with another account"
        ) from error
    delete_image(removed_background, "backgrounds")
    await db.refresh(user)
    await db.refresh(user, attribute_names=["roles"])
    return await _me(db, user)


async def _check_password(user: User, password: str | None) -> None:
    """The account's password, with the same lockout as Sudo Mode (it's asked while signed in)."""
    await throttle.ensure_not_locked("sudo", user.id)
    if not password or not verify_password(password, user.password_hash):
        await throttle.record_failure("sudo", user.id)
        raise HTTPException(status_code=401, detail="Current password is incorrect")
    await throttle.record_success("sudo", user.id)


@router.post(
    "/me/password", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_csrf)]
)
async def change_current_user_password(
    payload: PasswordChangeRequest,
    session: Session = Depends(get_current_session),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await _check_password(user, payload.current_password)
    user.password_hash = hash_password(payload.new_password)
    await AuthService.revoke_sessions(db, [user.id], keep_session_id=session.id)
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="user.password_changed",
            target_type="user",
            target_id=user.id,
            details="Account password changed",
        )
    )
    await notifications.security_notice(db, user, "password_changed", method="changed")
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/me/mfa/disable",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_csrf)],
)
async def disable_current_user_mfa(
    payload: MfaDisableRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    user = await db.scalar(
        select(User).where(User.id == current_user.id).options(selectinload(User.roles))
    )
    if user is None or not user.totp_enabled or not user.totp_secret:
        raise HTTPException(status_code=409, detail="Multi-factor authentication is not enabled")
    if requires_mfa(user):
        raise HTTPException(status_code=409, detail="Your account policy requires MFA")
    if user.password_hash:
        await _check_password(user, payload.current_password)
    await throttle.ensure_not_locked("mfa", user.id)
    if not await mfa_service.verify_second_factor(
        db, user, code=payload.code, recovery_code=payload.recovery_code
    ):
        await throttle.record_failure("mfa", user.id)
        raise HTTPException(status_code=401, detail="Authenticator code is invalid")
    await throttle.record_success("mfa", user.id)
    await mfa_service.disable_mfa(db, user)
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="user.mfa_disabled",
            target_type="user",
            target_id=user.id,
            details="Authenticator-based MFA disabled",
        )
    )
    await notifications.security_notice(db, user, "mfa_disabled")
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def _replace_image(
    request: Request,
    user: User,
    db: AsyncSession,
    *,
    kind: MediaKind,
    attribute: str,
    clear_gradient: bool = False,
) -> str:
    content, extension = await read_upload(request.stream(), kind)
    path, url = write_image(content, extension, kind)
    previous_url = getattr(user, attribute)
    setattr(user, attribute, url)
    if clear_gradient:
        user.profile_gradient_start = user.profile_gradient_end = None
    try:
        await db.commit()
    except SQLAlchemyError:
        await db.rollback()
        path.unlink(missing_ok=True)
        raise
    if previous_url != url:
        delete_image(previous_url, kind)
    return url


@router.post("/me/avatar", dependencies=[Depends(require_csrf)])
async def upload_current_user_avatar(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    return {
        "avatar_url": await _replace_image(
            request, user, db, kind="avatars", attribute="avatar_url"
        )
    }


@router.post("/me/profile-background", dependencies=[Depends(require_csrf)])
async def upload_profile_background(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Upload or replace the profile background image (clears any gradient)."""
    url = await _replace_image(
        request,
        user,
        db,
        kind="backgrounds",
        attribute="profile_background_url",
        clear_gradient=True,
    )
    return {"profile_background_url": url}


@router.delete("/me/profile-background", status_code=204, dependencies=[Depends(require_csrf)])
async def remove_profile_background(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    previous_url, user.profile_background_url = user.profile_background_url, None
    await db.commit()
    delete_image(previous_url, "backgrounds")
    return Response(status_code=204)


async def _presence(db: AsyncSession, user: User) -> PresenceResponse:
    until = user.invisible_until
    if until is not None and until.tzinfo is None:
        until = until.replace(tzinfo=UTC)
    return PresenceResponse(
        status=user.presence_status,
        custom_status=user.custom_status,
        invisible_until=until,
        effective=await presence_for(db, user),
    )


@router.get("/me/presence", response_model=PresenceResponse)
async def read_presence(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PresenceResponse:
    if expire_invisibility(user):
        await db.commit()
    return await _presence(db, user)


@router.put("/me/presence", response_model=PresenceResponse, dependencies=[Depends(require_csrf)])
async def update_presence(
    payload: PresenceUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PresenceResponse:
    fields = payload.model_fields_set
    if "status" in fields and payload.status is not None:
        user.presence_status = payload.status
        user.invisible_until = (
            datetime.now(UTC) + timedelta(minutes=payload.invisible_minutes)
            if payload.status == "invisible" and payload.invisible_minutes
            else None
        )
        if payload.status == "online":
            user.last_active_at = datetime.now(UTC)
    if "custom_status" in fields:
        user.custom_status = payload.custom_status
    await db.commit()
    return await _presence(db, user)


@router.post(
    "/me/presence/heartbeat",
    response_model=PresenceResponse,
    dependencies=[Depends(require_csrf)],
)
async def presence_heartbeat(
    payload: PresenceHeartbeatRequest,
    session: Session = Depends(get_current_session),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PresenceResponse:
    """Client heartbeat (~every 60 s while a HungerNet tab is open).

    Keeps the session "connected" even when no other API calls are made and records real
    user activity for automatic idle detection. Also restores normal presence once a
    temporary invisibility window has expired.
    """
    now = datetime.now(UTC)
    session.last_seen_at = now
    if payload.active:
        last_active = user.last_active_at
        if last_active is not None and last_active.tzinfo is None:
            last_active = last_active.replace(tzinfo=UTC)
        if last_active is None or now - last_active >= HEARTBEAT_INTERVAL / 2:
            user.last_active_at = now
    expire_invisibility(user, now=now)
    await db.commit()
    return await _presence(db, user)


@router.get("/me/identities", response_model=list[LinkedIdentityResponse])
async def list_linked_identities(
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> list[LinkedIdentityResponse]:
    identities = await db.scalars(
        select(Identity).where(Identity.user_id == user_id).order_by(Identity.created_at)
    )
    return [
        LinkedIdentityResponse(
            provider=item.provider,
            linked_at=item.created_at,
            provider_email=item.provider_email,
        )
        for item in identities
    ]


@router.post(
    "/me/identities/{provider}/start",
    dependencies=[Depends(require_csrf), Depends(require_sudo)],
)
async def start_identity_link(
    provider: str,
    request: Request,
    response: Response,
    session: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    provider = provider.lower()
    if provider not in settings.allowed_oauth_providers:
        raise HTTPException(status_code=404, detail="Unsupported OAuth provider")
    provider_settings = await load_provider_config(provider, db)
    if provider_settings is None:
        raise HTTPException(status_code=404, detail="Unsupported OAuth provider")

    redirect_uri = f"{OAUTH_CALLBACK_ENDPOINT.rstrip('/')}/auth/oauth/{provider}/callback"
    # Return to the Account app that started the link (normal, workers, or local mode).
    origin = request.headers.get("origin", "")
    account_origin = origin if origin in ACCOUNT_ORIGINS else RETURN_ORIGINS[0]
    return_to = f"{account_origin}/security"
    try:
        transaction, state, challenge = await AuthService.begin_oauth(
            db,
            provider=provider,
            redirect_uri=redirect_uri,
            return_to=return_to,
            purpose="link",
            user_id=session.user_id,
            session_id=session.id,
        )
        url = authorization_url(
            provider,
            state=state,
            nonce=transaction.nonce,
            code_challenge=challenge,
            redirect_uri=redirect_uri,
            config=provider_settings,
        )
    except (AuthFlowError, OAuthProviderError) as error:
        raise HTTPException(status_code=503, detail="OAuth provider is unavailable") from error
    response.set_cookie(
        f"{settings.csrf_cookie_name}_oauth",
        state,
        max_age=600,
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
        domain=shared_cookie_domain(request.headers.get("origin")),
        path=f"{API_ROUTE_PREFIX}/auth/oauth/{provider}/callback",
    )
    return {"authorization_url": url}


@router.delete(
    "/me/identities/{provider}",
    status_code=204,
    dependencies=[Depends(require_csrf), Depends(require_sudo)],
)
async def unlink_identity(
    provider: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    identity = await db.scalar(
        select(Identity).where(Identity.user_id == user.id, Identity.provider == provider.lower())
    )
    if identity is None:
        raise HTTPException(status_code=404, detail="Linked identity not found")
    identity_count = await db.scalar(
        select(func.count()).select_from(Identity).where(Identity.user_id == user.id)
    )
    if (
        (identity_count or 0) <= 1
        and not user.password_hash
        and not await passkeys.count_for(db, user.id)
    ):
        raise HTTPException(status_code=409, detail="Cannot remove the last sign-in method")
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="identity.unlinked",
            target_type="identity",
            target_id=identity.id,
            details=f"Unlinked provider {identity.provider}",
        )
    )
    await notifications.security_notice(
        db,
        user,
        "identity_unlinked",
        provider=PROVIDER_NAMES.get(identity.provider, identity.provider),
    )
    await db.delete(identity)
    await db.commit()
    return Response(status_code=204)


@router.get("/me/sessions", response_model=list[SessionDeviceResponse])
async def list_sessions(
    current: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> list[SessionDeviceResponse]:
    sessions = await db.scalars(
        select(Session)
        .where(Session.user_id == current.user_id, Session.revoked_at.is_(None))
        .order_by(Session.last_seen_at.desc())
    )
    return [
        SessionDeviceResponse(
            id=item.id,
            device_label=item.device_label,
            created_at=item.created_at,
            last_seen_at=item.last_seen_at,
            expires_at=item.expires_at,
            current=item.id == current.id,
        )
        for item in sessions
    ]


@router.delete("/me/sessions/{session_id}", status_code=204, dependencies=[Depends(require_csrf)])
async def revoke_session(
    session_id: str,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    session = await db.scalar(
        select(Session).where(
            Session.id == session_id, Session.user_id == user_id, Session.revoked_at.is_(None)
        )
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    session.revoked_at = datetime.now(UTC)
    await db.commit()
    response = Response(status_code=204)
    current_token = request.cookies.get(settings.session_cookie_name)
    current_claims = verify_session_token(current_token) if current_token else None
    if current_claims and current_claims.get("sid") == session_id:
        cookie_domain = shared_cookie_domain(request.headers.get("origin"))
        response.delete_cookie(settings.session_cookie_name, domain=cookie_domain, path="/")
    return response


@router.delete("/me/sessions", status_code=204, dependencies=[Depends(require_csrf)])
async def revoke_other_sessions(
    current: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> Response:
    sessions = await db.scalars(
        select(Session).where(Session.user_id == current.user_id, Session.revoked_at.is_(None))
    )
    now = datetime.now(UTC)
    for session in sessions:
        if session.id != current.id:
            session.revoked_at = now
    await db.commit()
    return Response(status_code=204)


# Deleting your own account -------------------------------------------------------------------


async def _account(db: AsyncSession, user_id: str) -> User:
    account = await db.scalar(
        select(User).where(User.id == user_id).options(selectinload(User.roles))
    )
    if account is None:
        raise HTTPException(status_code=404, detail="Account not found")
    return account


def _plan_response(plan: DeletionPlan) -> AccountDeletionPlanResponse:
    def team(item: Team) -> AccountDeletionTeam:
        return AccountDeletionTeam(slug=item.slug, name=item.name, members=len(item.members))

    return AccountDeletionPlanResponse(
        projects=[
            ProjectRef(
                id=project.id,
                slug=project.slug,
                title=project.title,
                listing=project.listing,
                icon_url=project.icon_url,
            )
            for project in plan.projects
        ],
        teams=[team(item) for item in plan.teams],
        blocking_teams=[team(item) for item in plan.blocking_teams],
        last_superuser=plan.last_superuser,
        blocked=plan.blocked,
    )


@router.get("/me/deletion", response_model=AccountDeletionPlanResponse)
async def account_deletion_plan(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AccountDeletionPlanResponse:
    """What deleting your account would remove, and anything that has to happen first."""
    return _plan_response(await deletion_plan(db, await _account(db, user.id)))


@router.post(
    "/me/delete",
    status_code=204,
    dependencies=[Depends(require_csrf), Depends(require_sudo)],
)
async def delete_own_account(
    payload: AccountDeleteRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Delete your account for good, with the projects and solo teams you own."""
    account = await _account(db, user.id)
    if payload.username.strip().lstrip("@").lower() != account.username.lower():
        raise HTTPException(status_code=422, detail="Type your username to confirm")
    plan = await deletion_plan(db, account)
    if plan.last_superuser:
        raise HTTPException(
            status_code=409,
            detail="You're the last superuser. Make someone else a superuser first.",
        )
    if plan.blocking_teams:
        names = ", ".join(team.name for team in plan.blocking_teams)
        raise HTTPException(
            status_code=409,
            detail=f"Hand on ownership of these teams first: {names}",
        )
    await delete_account(db, account, plan)
    response = Response(status_code=204)
    clear_auth_cookies(response, request.headers.get("origin"))
    return response


# Terms of service and privacy policy ---------------------------------------------------------


def _legal_status(user: User) -> LegalStatusResponse:
    return LegalStatusResponse(
        terms_version=TERMS_VERSION,
        privacy_version=PRIVACY_VERSION,
        accepted_terms_version=user.terms_version,
        terms_accepted_at=user.terms_accepted_at,
        seen_privacy_version=user.privacy_version,
        needs_terms=user.terms_version != TERMS_VERSION,
        needs_privacy=user.privacy_version != PRIVACY_VERSION,
    )


@router.get("/me/legal", response_model=LegalStatusResponse)
async def legal_status(user: User = Depends(get_current_user)) -> LegalStatusResponse:
    """Drives the banner that asks for the current terms (and shows privacy policy updates)."""
    return _legal_status(user)


@router.post("/me/legal", response_model=LegalStatusResponse, dependencies=[Depends(require_csrf)])
async def accept_legal(
    payload: LegalAcceptRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LegalStatusResponse:
    if payload.terms_version is None and payload.privacy_version is None:
        raise HTTPException(status_code=422, detail="Nothing to accept")
    for given, current in (
        (payload.terms_version, TERMS_VERSION),
        (payload.privacy_version, PRIVACY_VERSION),
    ):
        if given is not None and given != current:
            raise HTTPException(
                status_code=409, detail="These documents have changed. Reload to see them."
            )
    if payload.terms_version is not None and user.terms_version != TERMS_VERSION:
        user.terms_version = TERMS_VERSION
        user.terms_accepted_at = datetime.now(UTC)
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                action="user.terms_accepted",
                target_type="user",
                target_id=user.id,
                details=f"Accepted the terms of service of {TERMS_VERSION}",
            )
        )
    if payload.privacy_version is not None:
        user.privacy_version = PRIVACY_VERSION
    await db.commit()
    return _legal_status(user)
