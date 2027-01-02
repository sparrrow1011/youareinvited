"""Takes the hidden details out of a photo: where it was taken, on which phone, when.

Other guests can open the photos in an album, and phones often save the exact
place in the file. The picture itself is copied byte for byte, never saved again,
so nothing is lost and a big photo needs no extra memory. Which way up it goes
is kept.
"""

from __future__ import annotations

import io
import re
import struct
import zlib

from PIL import Image

ORIENTATION = 0x0112
EXIF_HEADER = b'Exif\x00\x00'
PNG_START = b'\x89PNG\r\n\x1a\n'
PNG_DETAILS = {b'eXIf', b'tEXt', b'zTXt', b'iTXt', b'tIME'}
WEBP_PICTURE = {b'VP8 ', b'VP8L', b'VP8X', b'ALPH', b'ANIM', b'ANMF', b'ICCP'}
WEBP_HAS_EXIF, WEBP_HAS_XMP = 0x08, 0x04
# In JPEG picture data, 0xFF is followed by 0x00 or a restart marker. Anything else starts a new part.
JPEG_NEXT_PART = re.compile(rb'\xff+[^\x00\xff\xd0-\xd7]')


class UnreadablePhoto(ValueError):
    """Not a JPEG, PNG or WEBP we can follow."""


def _turned(data: bytes) -> bytes:
    """EXIF holding only which way up the photo goes, or nothing if it is upright."""
    with Image.open(io.BytesIO(data)) as picture:
        turn = picture.getexif().get(ORIENTATION)
    if turn not in range(2, 9):
        return b''
    exif = Image.Exif()
    exif[ORIENTATION] = turn
    return exif.tobytes().removeprefix(EXIF_HEADER)


def _jpeg(data: bytes, turned: bytes) -> bytes:
    out = bytearray(b'\xff\xd8')
    if turned:
        out += b'\xff\xe1' + struct.pack('>H', len(EXIF_HEADER + turned) + 2) + EXIF_HEADER + turned
    at = 2
    while True:
        if data[at] != 0xFF:
            raise UnreadablePhoto('Lost in the JPEG.')
        while data[at] == 0xFF:
            at += 1
        marker = data[at]
        at += 1
        if marker == 0xD9:  # the end. Phones add more pictures after it, with their own details.
            return bytes(out + b'\xff\xd9')
        end = at + struct.unpack_from('>H', data, at)[0]
        if end > len(data):
            raise UnreadablePhoto('The JPEG is cut short.')
        part = data[at:end]
        keep = not (0xE1 <= marker <= 0xEF or marker == 0xFE) or (
            (marker == 0xE2 and part[2:].startswith(b'ICC_PROFILE\x00'))  # colours
            or (marker == 0xEE and part[2:].startswith(b'Adobe'))  # how colours are stored
        )
        if keep:
            out += bytes((0xFF, marker)) + part
        at = end
        if marker == 0xDA:  # picture data follows
            following = JPEG_NEXT_PART.search(data, at)
            if following is None:  # cut short, but what is there still shows
                return bytes(out + data[at:] + b'\xff\xd9')
            out += data[at:following.start()]
            at = following.start()


def _png(data: bytes, turned: bytes) -> bytes:
    out = bytearray(PNG_START)
    at = len(PNG_START)
    while True:
        size, kind = struct.unpack_from('>I4s', data, at)
        end = at + size + 12
        if end > len(data):
            raise UnreadablePhoto('The PNG is cut short.')
        if kind == b'IDAT' and turned:
            out += struct.pack('>I4s', len(turned), b'eXIf') + turned
            out += struct.pack('>I', zlib.crc32(b'eXIf' + turned))
            turned = b''
        if kind not in PNG_DETAILS:
            out += data[at:end]
        at = end
        if kind == b'IEND':
            return bytes(out)


def _webp(data: bytes, turned: bytes) -> bytes:
    body = bytearray(b'WEBP')
    at, stop = 12, min(struct.unpack_from('<I', data, 4)[0] + 8, len(data))
    while at + 8 <= stop:
        kind, size = struct.unpack_from('<4sI', data, at)
        end = at + 8 + size
        if end > stop:
            raise UnreadablePhoto('The WEBP is cut short.')
        if kind in WEBP_PICTURE:
            part = bytearray(data[at:end])
            if kind == b'VP8X':
                part[8] &= ~(WEBP_HAS_EXIF | WEBP_HAS_XMP) & 0xFF
                part[8] |= WEBP_HAS_EXIF if turned else 0
            body += part + b'\x00' * (size % 2)
        at = end + size % 2
    if turned:
        body += struct.pack('<4sI', b'EXIF', len(turned)) + turned + b'\x00' * (len(turned) % 2)
    return b'RIFF' + struct.pack('<I', len(body)) + bytes(body)


def without_details(data: bytes) -> bytes:
    """The same photo with nothing in it but the picture. Raises UnreadablePhoto."""
    if data.startswith(b'\xff\xd8'):
        clean = _jpeg
    elif data.startswith(PNG_START):
        clean = _png
    elif data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        clean = _webp
    else:
        raise UnreadablePhoto('Not a JPEG, PNG or WEBP.')
    try:
        return clean(data, _turned(data))
    except (IndexError, struct.error, OSError, SyntaxError) as error:
        raise UnreadablePhoto(str(error)) from error
