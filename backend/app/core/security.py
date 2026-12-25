from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import os
import secrets
import struct
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

from cryptography.fernet import Fernet, InvalidToken, MultiFernet

from app.core.config import settings

_ENCRYPTED_SECRET_PREFIX = "fernet:v1:"
# OWASP's recommendation for PBKDF2-SHA256.
PASSWORD_ITERATIONS = 600_000
# More than any hash of ours would use: a damaged row mustn't keep a thread busy for minutes.
_MAX_ITERATIONS = 10_000_000
# Hashing takes about a tenth of a second of pure work. Threads of its own keep that off the
# event loop, and their number keeps a flood of sign-ins from taking every core.
_password_threads = ThreadPoolExecutor(
    max_workers=min(4, os.cpu_count() or 1), thread_name_prefix="password"
)
_COMMON_PASSWORDS = frozenset(
    {
        "123456",
        "123456789",
        "12345678",
        "1234567",
        "1234567890",
        "111111",
        "123123",
        "abc123",
        "password",
        "password1",
        "password123",
        "passw0rd",
        "qwerty",
        "qwerty123",
        "qwertyuiop",
        "1q2w3e4r",
        "letmein",
        "welcome",
        "admin",
        "login",
        "princess",
        "football",
        "iloveyou",
        "monkey",
        "dragon",
        "sunshine",
        "master",
        "whatever",
        "freedom",
        "starwars",
        "trustno1",
        "changeme",
        "hunter2",
        "correcthorsebatterystaple",
    }
)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode((data + pad).encode("ascii"))


def generate_session_token(
    subject: str,
    session_id: str,
    *,
    scope: str = "session",
    audience: str | None = None,
    expires_minutes: int | None = None,
) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": subject,
        "sid": session_id,
        "scope": scope,
        "iat": int(now.timestamp()),
        "exp": int(
            (
                now + timedelta(minutes=expires_minutes or settings.access_token_expiry_minutes)
            ).timestamp()
        ),
    }
    if audience:
        payload["aud"] = audience

    header = {"alg": settings.jwt_algorithm, "typ": "JWT"}
    encoded_header = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    encoded_payload = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{encoded_header}.{encoded_payload}".encode("ascii")
    signature = hmac.new(
        settings.jwt_secret.encode("utf-8"), signing_input, hashlib.sha256
    ).digest()
    return f"{encoded_header}.{encoded_payload}.{_b64url_encode(signature)}"


def verify_session_token(token: str) -> dict | None:
    if not token.isascii():
        return None
    try:
        header_b64, payload_b64, signature_b64 = token.split(".")
    except ValueError:
        return None

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    try:
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(header, dict) or header.get("alg") != settings.jwt_algorithm:
        return None

    expected = hmac.new(
        settings.jwt_secret.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()
    try:
        actual = _b64url_decode(signature_b64)
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None

    if not hmac.compare_digest(expected, actual) or not isinstance(payload, dict):
        return None
    now = int(datetime.now(UTC).timestamp())
    if not isinstance(payload.get("exp"), int) or payload["exp"] <= now:
        return None
    if not isinstance(payload.get("iat"), int) or payload["iat"] > now + 60:
        return None
    if not isinstance(payload.get("sub"), str) or not isinstance(payload.get("sid"), str):
        return None

    return payload


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS)
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${_b64url_encode(salt)}${_b64url_encode(digest)}"


def verify_password(password: str, encoded: str | None) -> bool:
    if not encoded:
        return False
    try:
        algorithm, iterations, salt, expected = encoded.split("$")
        # Not only today's count: raising it mustn't lock out everyone hashed before.
        if algorithm != "pbkdf2_sha256" or not 1 <= int(iterations) <= _MAX_ITERATIONS:
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), _b64url_decode(salt), int(iterations)
        )
        return hmac.compare_digest(digest, _b64url_decode(expected))
    except (ValueError, TypeError):
        return False


def password_needs_rehash(encoded: str) -> bool:
    """Whether ``encoded`` was made with fewer iterations than a new hash gets."""
    try:
        return int(encoded.split("$")[1]) < PASSWORD_ITERATIONS
    except (IndexError, ValueError):
        return False


async def hash_password_async(password: str) -> str:
    """``hash_password`` for request handlers: other requests go on meanwhile."""
    return await asyncio.get_running_loop().run_in_executor(
        _password_threads, hash_password, password
    )


async def verify_password_async(password: str, encoded: str | None) -> bool:
    return await asyncio.get_running_loop().run_in_executor(
        _password_threads, verify_password, password, encoded
    )


def validate_password(password: str) -> str:
    if len(password) < 12:
        raise ValueError("Password must be at least 12 characters")
    if not any(not character.isalnum() and not character.isspace() for character in password):
        raise ValueError("Password must contain at least one symbol")
    normalized = "".join(character for character in password.casefold() if character.isalnum())
    if normalized in _COMMON_PASSWORDS:
        raise ValueError("Choose a less common password")
    return password


def new_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def hash_totp_secret(secret: str) -> str:
    return hashlib.sha256(secret.encode("ascii")).hexdigest()


def encrypt_secret(value: str) -> str:
    return _ENCRYPTED_SECRET_PREFIX + _fernet().encrypt(value.encode("utf-8")).decode("ascii")


def decrypt_secret(value: str) -> str:
    if not value.startswith(_ENCRYPTED_SECRET_PREFIX):
        return value
    try:
        plaintext = _fernet().decrypt(value[len(_ENCRYPTED_SECRET_PREFIX) :].encode("ascii"))
    except (InvalidToken, ValueError) as error:
        raise ValueError("Stored secret could not be decrypted") from error
    return plaintext.decode("utf-8")


def _derived_fernet(key_material: str) -> Fernet:
    derived_key = hashlib.sha256(
        b"HungerNet TOTP encryption v1\0" + key_material.encode("utf-8")
    ).digest()
    return Fernet(base64.urlsafe_b64encode(derived_key))


def _fernet() -> MultiFernet:
    """Encrypts with the first key and decrypts with any: ``ENCRYPTION_KEY`` and the ones before
    it, then ``JWT_SECRET`` and its predecessors, which did this before there was a key for it."""
    keys = [*settings.encryption_keys, settings.jwt_secret, *settings.previous_jwt_secrets]
    return MultiFernet([_derived_fernet(key) for key in keys])


def reencrypt_secret(value: str) -> str:
    """``value`` encrypted with the current key (``python -m app.cli.secrets reencrypt``)."""
    return encrypt_secret(decrypt_secret(value))


def encrypt_totp_secret(secret: str) -> str:
    return encrypt_secret(secret)


def decrypt_totp_secret(value: str) -> str:
    return decrypt_secret(value)


def verify_totp(secret: str, code: str, *, at_time: int | None = None) -> bool:
    return totp_step(secret, code, at_time=at_time) is not None


def totp_step(secret: str, code: str, *, at_time: int | None = None) -> int | None:
    """The 30-second step ``code`` is valid for (one step of clock drift allowed), or None.

    Callers that sign someone in store the step and refuse it next time, so a code that was
    seen (over a shoulder, in a phishing proxy) can't be used a second time.
    """
    if len(code) != 6 or not code.isdigit():
        return None
    try:
        key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
    except (ValueError, TypeError):
        return None
    counter = int((time.time() if at_time is None else at_time) // 30)
    matched: int | None = None
    for offset in (-1, 0, 1):
        digest = hmac.new(key, struct.pack(">Q", counter + offset), hashlib.sha1).digest()
        position = digest[-1] & 0x0F
        value = struct.unpack(">I", digest[position : position + 4])[0] & 0x7FFFFFFF
        if hmac.compare_digest(f"{value % 1_000_000:06d}", code):
            matched = counter + offset
    return matched


def keyed_hash(value: str, purpose: str) -> str:
    """HMAC-SHA256 of ``value`` under a key derived from ``JWT_SECRET`` for ``purpose``.

    Used for emailed tokens, short codes and recovery codes: without the server key a copy of
    the database is not enough to test guesses offline.
    """
    return _keyed_hash(value, purpose, settings.jwt_secret)


def keyed_hashes(value: str, purpose: str) -> list[str]:
    """``keyed_hash`` under the current ``JWT_SECRET`` and each former one, to find something
    that was stored before it was replaced."""
    return [
        _keyed_hash(value, purpose, key)
        for key in (settings.jwt_secret, *settings.previous_jwt_secrets)
    ]


def _keyed_hash(value: str, purpose: str, secret: str) -> str:
    context = b"HungerNet keyed hash v1\0" + purpose.encode("utf-8") + b"\0"
    key = hashlib.sha256(context + secret.encode()).digest()
    return hmac.new(key, value.encode("utf-8"), hashlib.sha256).hexdigest()


def same_secret(first: str, second: str) -> bool:
    """Constant-time comparison of text that may hold anything (``hmac`` refuses non-ASCII)."""
    return hmac.compare_digest(first.encode("utf-8"), second.encode("utf-8"))


def new_token() -> str:
    """A URL-safe secret for emailed links (256 bits)."""
    return secrets.token_urlsafe(32)


def new_numeric_code(digits: int = 6) -> str:
    return "".join(secrets.choice("0123456789") for _ in range(digits))


# No 0/O, 1/l/i: recovery codes are read off paper and typed by hand.
_RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"


def new_recovery_code() -> str:
    raw = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(10))
    return f"{raw[:5]}-{raw[5:]}"


def normalize_recovery_code(code: str) -> str:
    return "".join(character for character in code.lower() if character.isalnum())


def create_pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    challenge = _b64url_encode(hashlib.sha256(verifier.encode("ascii")).digest())
    return verifier, challenge
