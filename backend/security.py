"""Security, password hashing, token verification, and upload validation utilities."""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import time
from pathlib import Path
from typing import Any, Optional, Tuple

from PIL import Image, UnidentifiedImageError

_SESSION_SECRET_ENV = os.getenv("SESSION_SECRET", "").strip()
SESSION_SECRET = _SESSION_SECRET_ENV if len(_SESSION_SECRET_ENV) >= 16 else secrets.token_hex(32)
SESSION_TTL_SECONDS = 24 * 60 * 60
MAX_UPLOAD_MB = max(1, min(int(os.getenv("MEDSCAN_MAX_UPLOAD_MB", "10")), 25))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
ALLOWED_MIME_TYPES = {"image/png", "image/jpeg"}


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return f"{salt.hex()}:{derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, key_hex = stored_hash.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(key_hex)
    except ValueError:
        return False
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return hmac.compare_digest(derived, expected)


def create_access_token(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "iat": int(time.time()),
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
        "jti": secrets.token_hex(8),
    }
    encoded = base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).rstrip(b"=").decode("ascii")
    sig = hmac.new(SESSION_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=").decode("ascii")
    return f"{encoded}.{sig_b64}"


def verify_access_token(token: str) -> Optional[dict[str, Any]]:
    parts = token.split(".")
    if len(parts) != 2:
        return None
    encoded, provided_sig = parts
    expected_sig = base64.urlsafe_b64encode(
        hmac.new(SESSION_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    ).rstrip(b"=").decode("ascii")
    if not hmac.compare_digest(provided_sig, expected_sig):
        return None
    padded = encoded + "=" * ((4 - len(encoded) % 4) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except (ValueError, json.JSONDecodeError):
        return None
    if not isinstance(payload.get("sub"), str) or int(payload.get("exp", 0)) < int(time.time()):
        return None
    return payload


def sanitize_filename(filename: str) -> str:
    base = Path(filename or "xray.png").name
    cleaned = re.sub(r"[^\w.\- ]+", "_", base)[:120]
    return cleaned or "xray.png"


def sanitize_note(note: str) -> str:
    return re.sub(r"[\r\n\t]+", " ", note or "").strip()[:280]


def validate_xray_bytes(data: bytes) -> Tuple[str, str, int, int, int]:
    """Validate format, magic bytes, dimensions, and integrity using Pillow.

    Returns (mime_type, extension, width, height, channels).
    """
    if len(data) == 0 or len(data) > MAX_UPLOAD_BYTES:
        raise ValueError(f"File must be non-empty and under {MAX_UPLOAD_MB} MB.")

    is_png = data[:8] == b"\x89PNG\r\n\x1a\n"
    is_jpeg = data[:3] == b"\xff\xd8\xff"
    if not (is_png or is_jpeg):
        raise ValueError("Unsupported format. Only PNG, JPG, and JPEG chest X-rays are accepted.")

    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
        with Image.open(io.BytesIO(data)) as img:
            width, height = img.size
            mode = img.mode
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("Uploaded file could not be decoded as a valid image.") from exc

    if width < 128 or height < 128:
        raise ValueError(f"Image resolution ({width}x{height}) is below minimum 128x128.")
    if width > 8192 or height > 8192:
        raise ValueError(f"Image resolution ({width}x{height}) exceeds maximum 8192x8192.")

    channels = len(mode) if mode in {"L", "LA", "RGB", "RGBA"} else 3
    if is_png:
        return "image/png", ".png", width, height, channels
    return "image/jpeg", ".jpg", width, height, channels
