from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import ColumnElement, delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.legal import PRIVACY_VERSION, TERMS_VERSION
from app.core.security import (
    create_pkce_pair,
    generate_session_token,
    hash_password_async,
    hash_token,
    validate_password,
)
from app.db.models import (
    AppRefreshToken,
    AuditEvent,
    Identity,
    OAuthTransaction,
    Passkey,
    Role,
    Session,
    User,
    UserRole,
)
from app.integrations.oauth import OAuthIdentity
from app.services import account_tokens, mfa_service
from app.services.permission_service import PermissionService, needs_mfa
from app.services.username_service import generate_username


class AuthFlowError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400):
        self.code = code
        self.message = message
        self.status_code = status_code
        super().__init__(message)


class AuthService:
    @staticmethod
    async def register_local_user(
        db: AsyncSession,
        *,
        email: str,
        display_name: str,
        password: str,
    ) -> User:
        validate_password(password)
        existing = await db.scalar(select(User).where(func.lower(User.email) == email))
        if existing is not None:
            raise AuthFlowError("account_exists", "Email is already registered", 409)

        username = await generate_username(db, display_name)
        user = User(
            id=str(uuid4()),
            username=username,
            email=email,
            display_name=display_name,
            password_hash=await hash_password_async(password),
            totp_secret=None,
            totp_secret_hash=None,
            totp_enabled=False,
            terms_version=TERMS_VERSION,
            terms_accepted_at=datetime.now(UTC),
            privacy_version=PRIVACY_VERSION,
        )
        db.add(user)
        member_role = await PermissionService.seed_member_role(db)
        await db.flush()
        db.add(UserRole(user_id=user.id, role_id=member_role.id))
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                action="user.created",
                target_type="user",
                target_id=user.id,
                details="Created with email and password",
            )
        )
        await db.commit()
        await db.refresh(user)
        return user

    @staticmethod
    async def begin_oauth(
        db: AsyncSession,
        *,
        provider: str,
        redirect_uri: str,
        return_to: str,
        purpose: str = "login",
        user_id: str | None = None,
        session_id: str | None = None,
    ) -> tuple[OAuthTransaction, str, str]:
        verifier, challenge = create_pkce_pair()
        state = secrets.token_urlsafe(32)
        nonce = secrets.token_urlsafe(32)
        transaction = OAuthTransaction(
            state_hash=hash_token(state),
            provider=provider,
            redirect_uri=redirect_uri,
            return_to=return_to,
            code_verifier=verifier,
            nonce=nonce,
            purpose=purpose,
            user_id=user_id,
            session_id=session_id,
            expires_at=datetime.now(UTC) + timedelta(minutes=10),
        )
        db.add(transaction)
        await db.commit()
        return transaction, state, challenge

    @staticmethod
    async def consume_oauth_transaction(
        db: AsyncSession,
        *,
        provider: str,
        state: str,
    ) -> OAuthTransaction:
        now = datetime.now(UTC)
        transaction = await db.scalar(
            select(OAuthTransaction)
            .where(
                OAuthTransaction.state_hash == hash_token(state),
                OAuthTransaction.provider == provider,
                OAuthTransaction.consumed_at.is_(None),
                OAuthTransaction.expires_at > now,
            )
            .with_for_update()
        )
        if transaction is None:
            raise AuthFlowError("invalid_oauth_state", "OAuth state is invalid or expired")
        transaction.consumed_at = now
        await db.commit()
        return transaction

    @staticmethod
    async def resolve_identity(
        db: AsyncSession,
        *,
        provider: str,
        identity_data: OAuthIdentity,
        purpose: str = "login",
        linking_user_id: str | None = None,
    ) -> User:
        identity = await db.scalar(
            select(Identity).where(
                Identity.provider == provider,
                Identity.provider_subject == identity_data.provider_subject,
            )
        )
        now = datetime.now(UTC)

        if purpose == "link":
            if not linking_user_id:
                raise AuthFlowError(
                    "link_session_required", "Sign in before linking an identity", 401
                )
            user = await db.get(User, linking_user_id)
            if user is None or not user.is_active:
                raise AuthFlowError("user_unavailable", "Account is unavailable", 401)
            if identity and identity.user_id != user.id:
                raise AuthFlowError(
                    "identity_already_linked", "This identity belongs to another account", 409
                )
            if identity is None:
                identity_id = str(uuid4())
                db.add(
                    Identity(
                        id=identity_id,
                        user_id=user.id,
                        provider=provider,
                        provider_subject=identity_data.provider_subject,
                        provider_email=identity_data.email,
                        avatar_url=identity_data.avatar_url,
                        last_login_at=now,
                    )
                )
            else:
                identity_id = identity.id
                identity.last_login_at = now
            db.add(
                AuditEvent(
                    actor_user_id=user.id,
                    action="identity.linked",
                    target_type="identity",
                    target_id=identity_id,
                    details=f"Linked provider {provider}",
                )
            )
            await db.commit()
            return user

        if identity is not None:
            user = await db.get(User, identity.user_id)
            if user is None or not user.is_active:
                raise AuthFlowError("user_unavailable", "Account is unavailable", 401)
            identity.last_login_at = now
            if (
                user.email_verified_at is None
                and identity_data.email_verified
                and user.email
                and identity_data.email
                and user.email.lower() == identity_data.email.lower()
            ):
                user.email_verified_at = now  # the provider vouches for the same address
            await db.commit()
            return user

        normalized_email = identity_data.email.lower() if identity_data.email else None
        if normalized_email:
            existing_user = await db.scalar(
                select(User)
                .where(func.lower(User.email) == normalized_email)
                .options(
                    selectinload(User.roles).selectinload(Role.permissions),
                    selectinload(User.permissions),
                )
            )
            if existing_user is not None and AuthService._address_unproven(
                existing_user, identity_data
            ):
                await AuthService._claim_account(db, existing_user, provider, identity_data, now)
                return existing_user
            if existing_user is not None:
                raise AuthFlowError(
                    "identity_link_required",
                    "Sign in with the existing identity before linking this provider",
                    409,
                )

        username = await generate_username(db, identity_data.display_name)

        user = User(
            id=str(uuid4()),
            username=username,
            email=normalized_email,
            email_verified_at=now if normalized_email and identity_data.email_verified else None,
            display_name=identity_data.display_name[:120],
            # The provider buttons sit under a notice that continuing creates an account and
            # accepts the terms, so a provider sign-up records acceptance the same way.
            terms_version=TERMS_VERSION,
            terms_accepted_at=datetime.now(UTC),
            privacy_version=PRIVACY_VERSION,
        )
        db.add(user)
        db.add(
            Identity(
                user_id=user.id,
                provider=provider,
                provider_subject=identity_data.provider_subject,
                provider_email=normalized_email,
                avatar_url=identity_data.avatar_url,
                last_login_at=now,
            )
        )
        member_role = await PermissionService.seed_member_role(db)
        await db.flush()
        db.add(UserRole(user_id=user.id, role_id=member_role.id))
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                action="user.created",
                target_type="user",
                target_id=user.id,
                details=f"Created from {provider} identity",
            )
        )
        await db.commit()
        await db.refresh(user)
        return user

    @staticmethod
    def _address_unproven(user: User, identity_data: OAuthIdentity) -> bool:
        """Whether ``user`` only claims an address that this provider sign-in proves.

        Anyone can sign up with someone else's address, which mustn't keep its owner out.
        Accounts with permissions are left alone: those are never handed on automatically.
        """
        return (
            identity_data.email_verified
            and user.email_verified_at is None
            and user.is_active
            and not PermissionService.held_permissions(user)
        )

    @staticmethod
    async def _claim_account(
        db: AsyncSession,
        user: User,
        provider: str,
        identity_data: OAuthIdentity,
        now: datetime,
    ) -> None:
        """Hand an account to the proven owner of its address, as a password reset does: nothing
        that whoever signed up could still sign in with is kept."""
        user.email_verified_at = now
        user.password_hash = None
        await mfa_service.disable_mfa(db, user)
        await db.execute(delete(Passkey).where(Passkey.user_id == user.id))
        await db.execute(delete(Identity).where(Identity.user_id == user.id))
        await AuthService.revoke_sessions(db, [user.id])
        db.add(
            Identity(
                user_id=user.id,
                provider=provider,
                provider_subject=identity_data.provider_subject,
                provider_email=user.email,
                avatar_url=identity_data.avatar_url,
                last_login_at=now,
            )
        )
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                action="user.address_claimed",
                target_type="user",
                target_id=user.id,
                details=f"{provider} proved the unconfirmed address; other sign-ins were removed",
            )
        )
        await db.commit()

    @staticmethod
    async def revoke_sessions(
        db: AsyncSession, user_ids: list[str], *, keep_session_id: str | None = None
    ) -> None:
        """Sign accounts out everywhere (except ``keep_session_id``). The caller commits.

        A change of address somebody asked for in one of those sessions goes with them.
        """
        if not user_ids:
            return
        now = datetime.now(UTC)
        for model, session_column in (
            (Session, Session.id),
            (AppRefreshToken, AppRefreshToken.session_id),
        ):
            conditions: list[ColumnElement[bool]] = [
                model.user_id.in_(user_ids),
                model.revoked_at.is_(None),
            ]
            if keep_session_id is not None:
                conditions.append(session_column != keep_session_id)
            await db.execute(update(model).where(*conditions).values(revoked_at=now))
        await account_tokens.cancel_email_changes(db, user_ids)

    @staticmethod
    async def issue_session(
        db: AsyncSession,
        *,
        user: User,
        device_label: str | None = None,
    ) -> tuple[str, Session]:
        now = datetime.now(UTC)
        session_id = str(uuid4())
        days = settings.session_expiry_days
        if await needs_mfa(db, user.id):
            days = min(days, settings.privileged_session_days)
        expires_at = now + timedelta(days=days)
        token = generate_session_token(user.id, session_id, expires_minutes=days * 24 * 60)
        db_session = Session(
            id=session_id,
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=expires_at,
            last_seen_at=now,
            device_label=device_label[:160] if device_label else None,
        )
        db.add(db_session)
        await db.commit()
        return token, db_session
