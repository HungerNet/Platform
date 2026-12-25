"""Take the metadata out of uploaded images.

Photos carry where and when they were taken, the camera's serial number, sometimes a thumbnail
of the uncropped picture or a second image after the end. Uploads are public, so only what a
browser needs to draw the picture is kept: the pixels, the colour profile, animation timing and,
for JPEG, which way up it goes. Nothing is decoded or compressed again.
"""

from __future__ import annotations

import re
import struct


class DamagedImage(ValueError):
    """The file isn't built the way its format says."""


def strip_metadata(content: bytes, extension: str) -> bytes:
    try:
        return _STRIPPERS[extension](content)
    except (IndexError, struct.error) as error:  # it ends in the middle of something
        raise DamagedImage(extension) from error


# JPEG ----------------------------------------------------------------------------------------

_EXIF = b"Exif\0\0"
# The end of a scan: any marker except stuffed zeros and restarts, which belong to it.
_SCAN_END = re.compile(rb"\xff[^\x00\xd0-\xd7\xff]")
_SOI, _EOI, _SOS, _COM = 0xD8, 0xD9, 0xDA, 0xFE


def _jpeg(content: bytes) -> bytes:
    out = bytearray(content[:2])
    position, scans = 2, 0
    while True:
        if position >= len(content) and scans:
            break  # cut off after the picture: browsers show those too
        if content[position] != 0xFF:
            raise DamagedImage("jpeg")
        while content[position] == 0xFF:
            position += 1
        marker = content[position]
        position += 1
        if marker == _EOI:
            break
        (length,) = struct.unpack_from(">H", content, position)
        segment = content[position : position + length]
        if length < 2 or len(segment) != length:
            raise DamagedImage("jpeg")
        position += length
        if marker == 0xE1 and segment[2:].startswith(_EXIF):
            if (orientation := _orientation(segment[2 + len(_EXIF) :])) != 1:
                out += _orientation_segment(orientation)
        elif _needed(marker, segment[2:]):
            out += bytes((0xFF, marker)) + segment
        if marker == _SOS:
            scans += 1
            end = _SCAN_END.search(content, position)
            stop = end.start() if end else len(content)
            out += content[position:stop]
            position = stop
    if not scans:
        raise DamagedImage("jpeg")
    return bytes(out) + bytes((0xFF, _EOI))


def _needed(marker: int, body: bytes) -> bool:
    if marker == _COM:
        return False
    if 0xE0 <= marker <= 0xEF:  # APP0 is JFIF and APP14 Adobe's colour transform
        return marker in (0xE0, 0xEE) or (marker == 0xE2 and body.startswith(b"ICC_PROFILE\0"))
    return True


def _orientation(tiff: bytes) -> int:
    """The Exif orientation, 1 to 8. 1 (upright) when it isn't there or can't be read."""
    order = {b"II": "<", b"MM": ">"}.get(tiff[:2])
    if order is None:
        return 1
    try:
        (start,) = struct.unpack_from(f"{order}I", tiff, 4)
        (count,) = struct.unpack_from(f"{order}H", tiff, start)
        for index in range(count):
            tag, kind, _, value = struct.unpack_from(f"{order}HHIH", tiff, start + 2 + index * 12)
            if tag == 0x0112 and kind == 3:
                return value if 1 <= value <= 8 else 1
    except struct.error:
        pass
    return 1


def _orientation_segment(orientation: int) -> bytes:
    body = _EXIF + struct.pack(">2sHIHHHIHHI", b"MM", 42, 8, 1, 0x0112, 3, 1, orientation, 0, 0)
    return b"\xff\xe1" + struct.pack(">H", len(body) + 2) + body


# PNG -----------------------------------------------------------------------------------------

_PNG_METADATA = {b"eXIf", b"tEXt", b"zTXt", b"iTXt", b"tIME"}


def _png(content: bytes) -> bytes:
    out = bytearray(content[:8])
    position, seen = 8, set[bytes]()
    while b"IEND" not in seen:
        length, kind = struct.unpack_from(">I4s", content, position)
        chunk = content[position : position + 12 + length]
        if len(chunk) != 12 + length or (not seen and kind != b"IHDR"):
            raise DamagedImage("png")
        if kind not in _PNG_METADATA:
            out += chunk
        seen.add(kind)
        position += len(chunk)
    if b"IDAT" not in seen:
        raise DamagedImage("png")
    return bytes(out)


# WebP ----------------------------------------------------------------------------------------

_WEBP_KEPT = {b"VP8X", b"VP8 ", b"VP8L", b"ALPH", b"ANIM", b"ANMF", b"ICCP"}
_WEBP_HAS_METADATA = 0x08 | 0x04  # Exif, XMP


def _webp(content: bytes) -> bytes:
    (size,) = struct.unpack_from("<I", content, 4)
    end = min(len(content), size + 8)
    out = bytearray()
    position, seen = 12, set[bytes]()
    while position + 8 <= end:
        kind, length = struct.unpack_from("<4sI", content, position)
        chunk = bytearray(content[position : position + 8 + length])
        if len(chunk) != 8 + length:
            raise DamagedImage("webp")
        position += len(chunk) + length % 2
        if kind == b"VP8X":
            chunk[8] &= ~_WEBP_HAS_METADATA & 0xFF
        if kind in _WEBP_KEPT:
            out += chunk + b"\0" * (length % 2)
        seen.add(kind)
    if not seen & {b"VP8 ", b"VP8L", b"ANMF"}:
        raise DamagedImage("webp")
    return b"RIFF" + struct.pack("<I", len(out) + 4) + b"WEBP" + bytes(out)


# GIF -----------------------------------------------------------------------------------------

_GIF_LOOPS = (b"NETSCAPE2.0", b"ANIMEXTS1.0")


def _colour_table(flags: int) -> int:
    return 3 << ((flags & 7) + 1) if flags & 0x80 else 0


def _sub_blocks(content: bytes, position: int) -> int:
    while content[position]:
        position += content[position] + 1
    return position + 1


def _gif(content: bytes) -> bytes:
    position = 13 + _colour_table(content[10])
    out = bytearray(content[:position])
    pictures = 0
    while (kind := content[position]) != 0x3B:
        if kind == 0x2C:
            end = _sub_blocks(content, position + 11 + _colour_table(content[position + 9]))
            keep = True
            pictures += 1
        elif kind == 0x21:
            label = content[position + 1]
            end = _sub_blocks(content, position + 2)
            loops = content[position + 3 : position + 14] in _GIF_LOOPS
            keep = label == 0xF9 or (label == 0xFF and loops)
        else:
            raise DamagedImage("gif")
        if keep:
            out += content[position:end]
        position = end
    if not pictures:
        raise DamagedImage("gif")
    return bytes(out) + b"\x3b"


_STRIPPERS = {".jpg": _jpeg, ".png": _png, ".webp": _webp, ".gif": _gif}
