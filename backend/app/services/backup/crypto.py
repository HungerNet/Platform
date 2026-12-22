"""Encrypting backup files with AES-256-GCM, a megabyte at a time.

Layout: ``HNBACKUP1`` + 16-byte salt + 7-byte nonce prefix, then sealed chunks. Each chunk's
nonce holds its position and whether it is the last one, so chunks can't be reordered, dropped
or cut off without decryption failing (the STREAM construction). The key comes from
``BACKUP_ENCRYPTION_KEY`` through scrypt with the file's salt.
"""

from __future__ import annotations

import os
import struct
from pathlib import Path
from typing import BinaryIO

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAGIC = b"HNBACKUP1"
SALT_BYTES = 16
PREFIX_BYTES = 7
CHUNK_BYTES = 1024 * 1024
TAG_BYTES = 16
SCRYPT_COST = 2**15


class BackupDecryptionError(Exception):
    pass


def _cipher(passphrase: str, salt: bytes) -> AESGCM:
    return AESGCM(Scrypt(salt=salt, length=32, n=SCRYPT_COST, r=8, p=1).derive(passphrase.encode()))


def _nonce(prefix: bytes, position: int, last: bool) -> bytes:
    return prefix + struct.pack(">IB", position, 1 if last else 0)


def is_encrypted(path: Path) -> bool:
    with path.open("rb") as file:
        return file.read(len(MAGIC)) == MAGIC


def encrypt_file(source: Path, target: Path, passphrase: str) -> None:
    salt, prefix = os.urandom(SALT_BYTES), os.urandom(PREFIX_BYTES)
    cipher = _cipher(passphrase, salt)
    with source.open("rb") as reader, target.open("wb") as writer:
        writer.write(MAGIC + salt + prefix)
        chunk = reader.read(CHUNK_BYTES)
        position = 0
        while True:
            following = reader.read(CHUNK_BYTES)
            last = not following
            writer.write(cipher.encrypt(_nonce(prefix, position, last), chunk, MAGIC))
            if last:
                return
            chunk, position = following, position + 1


def _header(reader: BinaryIO) -> tuple[bytes, bytes]:
    if reader.read(len(MAGIC)) != MAGIC:
        raise BackupDecryptionError("This isn't an encrypted HungerNet backup")
    salt, prefix = reader.read(SALT_BYTES), reader.read(PREFIX_BYTES)
    if len(salt) != SALT_BYTES or len(prefix) != PREFIX_BYTES:
        raise BackupDecryptionError("The backup file is cut off")
    return salt, prefix


def decrypt_file(source: Path, target: Path, passphrase: str) -> None:
    """Decrypt ``source``; nothing is left at ``target`` when that fails."""
    sealed = CHUNK_BYTES + TAG_BYTES
    try:
        with source.open("rb") as reader, target.open("wb") as writer:
            salt, prefix = _header(reader)
            cipher = _cipher(passphrase, salt)
            chunk = reader.read(sealed)
            position = 0
            while True:
                following = reader.read(sealed)
                last = not following
                writer.write(cipher.decrypt(_nonce(prefix, position, last), chunk, MAGIC))
                if last:
                    return
                chunk, position = following, position + 1
    except BackupDecryptionError:
        target.unlink(missing_ok=True)
        raise
    except InvalidTag as error:
        target.unlink(missing_ok=True)
        raise BackupDecryptionError(
            "The backup can't be decrypted: wrong BACKUP_ENCRYPTION_KEY, or a damaged file"
        ) from error
