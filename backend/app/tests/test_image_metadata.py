from __future__ import annotations

import struct

import pytest

from app.services.image_metadata import DamagedImage, strip_metadata
from app.tests.helpers import png

GPS = b"52.5200 N 13.4050 E"


def _segment(marker: int, body: bytes) -> bytes:
    return bytes((0xFF, marker)) + struct.pack(">H", len(body) + 2) + body


def _exif(orientation: int) -> bytes:
    entries = struct.pack("<HHIHH", 0x0112, 3, 1, orientation, 0)
    return b"Exif\0\0" + struct.pack("<2sHIH", b"II", 42, 8, 1) + entries + bytes(4) + GPS


JPEG_HEAD = b"\xff\xd8" + _segment(0xE0, b"JFIF\0")
# Stuffed zeros and restart markers belong to the picture; a second scan makes it progressive.
SCAN = _segment(0xDA, b"\1") + b"\x12\xff\x00\x34\xff\xd0\x56"
PICTURE = _segment(0xE2, b"ICC_PROFILE\0sRGB") + _segment(0xDB, b"tables") + SCAN + SCAN


def _jpeg(*extra: bytes, after: bytes = b"") -> bytes:
    return JPEG_HEAD + b"".join(extra) + PICTURE + b"\xff\xd9" + after


def test_jpeg_keeps_the_picture_and_which_way_up_it_goes() -> None:
    metadata = (
        _segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0" + GPS),
        _segment(0xED, b"Photoshop 3.0\0" + GPS),
        _segment(0xE2, b"MPF\0" + GPS),
        _segment(0xFE, GPS),
    )
    photo = _jpeg(_segment(0xE1, _exif(1)), *metadata, after=b"\xff\xd8 second picture" + GPS)
    assert strip_metadata(photo, ".jpg") == _jpeg()

    turned = strip_metadata(_jpeg(_segment(0xE1, _exif(6)), *metadata), ".jpg")
    assert GPS not in turned and turned.count(b"Exif\0\0") == 1
    assert turned.endswith(PICTURE + b"\xff\xd9")
    assert strip_metadata(turned, ".jpg") == turned  # what's left reads as the same orientation
    assert strip_metadata(_jpeg()[:-2], ".jpg") == _jpeg()  # cut off at the very end


def test_png_keeps_the_picture() -> None:
    assert strip_metadata(png(b"Location\0" + GPS) + GPS, ".png") == png()


def _chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack("<4sI", kind, len(body)) + body + b"\0" * (len(body) % 2)


def _webp(*chunks: bytes) -> bytes:
    content = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(content)) + content


def test_webp_keeps_the_picture() -> None:
    picture = _chunk(b"VP8L", b"odd")
    flags = bytes((0x20 | 0x08 | 0x04, *bytes(9)))  # a colour profile, Exif and XMP
    photo = _webp(
        _chunk(b"VP8X", flags),
        _chunk(b"ICCP", b"sRGB"),
        picture,
        _chunk(b"EXIF", GPS),
        _chunk(b"XMP ", GPS),
    )
    plain = _webp(_chunk(b"VP8X", bytes((0x20, *bytes(9)))), _chunk(b"ICCP", b"sRGB"), picture)
    assert strip_metadata(photo + GPS, ".webp") == plain


def test_gif_keeps_its_frames() -> None:
    head = b"GIF89a" + struct.pack("<HHBBB", 1, 1, 0x80, 0, 0) + bytes(6)
    loops = b"\x21\xff\x0bNETSCAPE2.0\x03\x01\x00\x00\x00"
    frame = b"\x21\xf9\x04\0\0\0\0\0" + b"\x2c" + bytes(8) + b"\0" + b"\x02\x02\x44\x01\0"
    comment = b"\x21\xfe" + bytes((len(GPS),)) + GPS + b"\0"
    xmp = b"\x21\xff\x0bXMP DataXMP" + bytes((len(GPS),)) + GPS + b"\0"
    clean = head + loops + frame + frame + b"\x3b"
    photo = head + loops + comment + frame + xmp + frame + b"\x3b" + GPS
    assert strip_metadata(photo, ".gif") == clean


@pytest.mark.parametrize(
    ("content", "extension"),
    [
        (b"\xff\xd8\xffnot really", ".jpg"),
        (b"\xff\xd8\xff\xd9", ".jpg"),
        (png()[:-14], ".png"),
        (b"\x89PNG\r\n\x1a\n" + bytes(64), ".png"),
        (_webp(_chunk(b"EXIF", GPS)), ".webp"),
        (b"RIFF", ".webp"),
        (b"GIF89a", ".gif"),
        (b"GIF89a" + bytes(7) + b"\x3b", ".gif"),
    ],
)
def test_files_that_are_not_pictures_are_refused(content: bytes, extension: str) -> None:
    with pytest.raises(DamagedImage):
        strip_metadata(content, extension)
