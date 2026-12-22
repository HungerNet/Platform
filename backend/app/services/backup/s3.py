"""The few S3 calls backups need, signed with AWS Signature Version 4.

Works with Cloudflare R2 (endpoint ``https://<account>.r2.cloudflarestorage.com``, region
``auto``), Backblaze B2, MinIO and AWS itself. Addresses are path-style: ``endpoint/bucket/key``.
"""

from __future__ import annotations

import hashlib
import hmac
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit
from xml.etree import ElementTree

import httpx

EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()
_CHUNK = 1024 * 1024
# One PUT takes up to 5 GB; larger backups would need multipart uploads.
MAX_UPLOAD_BYTES = 5 * 1000**3


class S3Error(Exception):
    pass


@dataclass(frozen=True)
class S3Object:
    key: str
    size: int
    modified: datetime


def _hmac(key: bytes, value: str) -> bytes:
    return hmac.new(key, value.encode(), hashlib.sha256).digest()


def sign(
    *,
    method: str,
    url: str,
    query: dict[str, str],
    headers: dict[str, str],
    payload_hash: str,
    region: str,
    access_key: str,
    secret_key: str,
    now: datetime,
) -> str:
    """The ``Authorization`` header for a request (every given header is signed)."""
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    day = stamp[:8]
    signed = {name.lower(): " ".join(value.split()) for name, value in headers.items()}
    names = ";".join(sorted(signed))
    canonical = "\n".join(
        (
            method,
            quote(urlsplit(url).path or "/", safe="/~"),
            "&".join(
                f"{quote(name, safe='~')}={quote(value, safe='~')}"
                for name, value in sorted(query.items())
            ),
            "".join(f"{name}:{signed[name]}\n" for name in sorted(signed)),
            names,
            payload_hash,
        )
    )
    scope = f"{day}/{region}/s3/aws4_request"
    to_sign = "\n".join(
        ("AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(canonical.encode()).hexdigest())
    )
    key = _hmac(
        _hmac(_hmac(_hmac(f"AWS4{secret_key}".encode(), day), region), "s3"), "aws4_request"
    )
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    return (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{scope},"
        f"SignedHeaders={names},Signature={signature}"
    )


def _file_sha256(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


class S3Bucket:
    def __init__(
        self,
        *,
        endpoint: str,
        bucket: str,
        region: str,
        access_key: str,
        secret_key: str,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.endpoint = endpoint.rstrip("/")
        self.bucket = bucket
        self.region = region
        self.access_key = access_key
        self.secret_key = secret_key
        self._transport = transport

    async def _request(
        self,
        method: str,
        key: str = "",
        *,
        query: dict[str, str] | None = None,
        payload_hash: str = EMPTY_SHA256,
        content: Any = None,
        length: int | None = None,
        download_to: Path | None = None,
    ) -> bytes:
        now = datetime.now(UTC)
        path = f"/{self.bucket}" + (f"/{key}" if key else "")
        url = f"{self.endpoint}{quote(path, safe='/~')}"
        headers = {
            "Host": urlsplit(self.endpoint).netloc,
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": now.strftime("%Y%m%dT%H%M%SZ"),
        }
        headers["Authorization"] = sign(
            method=method,
            url=f"{self.endpoint}{path}",
            query=query or {},
            headers=headers,
            payload_hash=payload_hash,
            region=self.region,
            access_key=self.access_key,
            secret_key=self.secret_key,
            now=now,
        )
        if length is not None:
            headers["Content-Length"] = str(length)
        try:
            async with (
                httpx.AsyncClient(
                    timeout=httpx.Timeout(60, read=600, write=600), transport=self._transport
                ) as client,
                client.stream(
                    method, url, params=query or None, headers=headers, content=content
                ) as response,
            ):
                if response.is_error:
                    raise S3Error(_describe(response.status_code, await response.aread()))
                if download_to is None:
                    return await response.aread()
                with download_to.open("wb") as file:
                    async for chunk in response.aiter_bytes(_CHUNK):
                        file.write(chunk)
                return b""
        except httpx.HTTPError as error:
            raise S3Error(f"The bucket couldn't be reached ({type(error).__name__})") from error

    async def upload(self, path: Path, key: str) -> None:
        size = path.stat().st_size
        if size > MAX_UPLOAD_BYTES:
            raise S3Error("The backup is larger than one upload allows (5 GB)")

        async def chunks() -> AsyncIterator[bytes]:
            with path.open("rb") as file:
                while chunk := file.read(_CHUNK):
                    yield chunk

        await self._request(
            "PUT", key, payload_hash=_file_sha256(path), content=chunks(), length=size
        )

    async def download(self, key: str, path: Path) -> None:
        await self._request("GET", key, download_to=path)

    async def delete(self, key: str) -> None:
        await self._request("DELETE", key)

    async def list(self, prefix: str) -> list[S3Object]:
        objects: list[S3Object] = []
        token: str | None = None
        while True:
            query = {"list-type": "2", "prefix": prefix}
            if token:
                query["continuation-token"] = token
            root = ElementTree.fromstring(await self._request("GET", query=query))
            namespace = root.tag.partition("}")[0] + "}" if root.tag.startswith("{") else ""
            for item in root.iter(f"{namespace}Contents"):
                objects.append(
                    S3Object(
                        key=item.findtext(f"{namespace}Key") or "",
                        size=int(item.findtext(f"{namespace}Size") or 0),
                        modified=datetime.fromisoformat(
                            item.findtext(f"{namespace}LastModified") or "1970-01-01T00:00:00Z"
                        ),
                    )
                )
            token = root.findtext(f"{namespace}NextContinuationToken")
            if root.findtext(f"{namespace}IsTruncated") != "true" or not token:
                return objects


def _describe(status: int, body: bytes) -> str:
    try:
        root = ElementTree.fromstring(body)
        code = root.findtext("Code") or root.findtext("{*}Code") or ""
        message = root.findtext("Message") or root.findtext("{*}Message") or ""
    except ElementTree.ParseError:
        code = message = ""
    if code in ("SignatureDoesNotMatch", "InvalidAccessKeyId", "AccessDenied"):
        return f"The bucket refused the credentials ({code})"
    if code == "NoSuchBucket":
        return "That bucket doesn't exist"
    return f"The bucket answered {status}" + (f": {code} {message}".rstrip() if code else "")
