"""A passkey authenticator in software: what the browser and a phone do together."""

from __future__ import annotations

import hashlib
import json
import secrets
from typing import Any

import cbor2
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

ACCOUNT = "https://account.hungernet.dev"
_PRESENT, _VERIFIED, _BACKUP_ELIGIBLE, _BACKED_UP, _ATTESTED = 0x01, 0x04, 0x08, 0x10, 0x40


class Authenticator:
    """Holds one passkey. ``count`` is its signature counter; synced passkeys keep it at 0."""

    def __init__(self, *, verifies: bool = True, count: int = 0) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.credential_id = secrets.token_bytes(32)
        self.verifies = verifies
        self.count = count

    @property
    def id(self) -> str:
        return bytes_to_base64url(self.credential_id)

    def _client_data(self, kind: str, options: dict[str, Any], origin: str) -> bytes:
        return json.dumps(
            {
                "type": kind,
                "challenge": options["challenge"],
                "origin": origin,
                "crossOrigin": False,
            }
        ).encode()

    def _auth_data(self, rp_id: str, extra: bytes = b"", flags: int = 0) -> bytes:
        flags |= _PRESENT | _BACKUP_ELIGIBLE | _BACKED_UP
        if self.verifies:
            flags |= _VERIFIED
        return (
            hashlib.sha256(rp_id.encode()).digest()
            + bytes([flags])
            + self.count.to_bytes(4, "big")
            + extra
        )

    def create(
        self, options: dict[str, Any], *, origin: str = ACCOUNT, rp_id: str | None = None
    ) -> dict[str, Any]:
        """``navigator.credentials.create`` for the server's ``options``."""
        numbers = self.key.public_key().public_numbers()
        public_key = cbor2.dumps(
            {
                1: 2,
                3: -7,
                -1: 1,
                -2: numbers.x.to_bytes(32, "big"),
                -3: numbers.y.to_bytes(32, "big"),
            }
        )
        attested = (
            bytes(16) + len(self.credential_id).to_bytes(2, "big") + self.credential_id + public_key
        )
        auth_data = self._auth_data(rp_id or options["rp"]["id"], attested, _ATTESTED)
        return self._credential(
            {
                "clientDataJSON": self._client_data("webauthn.create", options, origin),
                "attestationObject": cbor2.dumps(
                    {"fmt": "none", "attStmt": {}, "authData": auth_data}
                ),
            },
            transports=["internal", "hybrid"],
        )

    def get(
        self, options: dict[str, Any], *, origin: str = ACCOUNT, rp_id: str | None = None
    ) -> dict[str, Any]:
        """``navigator.credentials.get`` for the server's ``options``."""
        client_data = self._client_data("webauthn.get", options, origin)
        auth_data = self._auth_data(rp_id or options["rpId"])
        signature = self.key.sign(
            auth_data + hashlib.sha256(client_data).digest(), ec.ECDSA(hashes.SHA256())
        )
        return self._credential(
            {
                "clientDataJSON": client_data,
                "authenticatorData": auth_data,
                "signature": signature,
            }
        )

    def _credential(self, response: dict[str, bytes], **extra: Any) -> dict[str, Any]:
        return {
            "id": self.id,
            "rawId": self.id,
            "type": "public-key",
            "clientExtensionResults": {},
            "response": {
                **{name: bytes_to_base64url(value) for name, value in response.items()},
                **extra,
            },
        }


def allowed_ids(options: dict[str, Any]) -> list[bytes]:
    return [base64url_to_bytes(item["id"]) for item in options.get("allowCredentials") or []]
