"""Pure-stdlib streaming image size & magic-byte MIME guard (zero PIL, zero SSRF)."""

from __future__ import annotations

from fastapi import UploadFile
from koma_contracts import ErrorCode

from app.core.deps import raise_api_error

_CHUNK_SIZE = 65_536


def detect_image_mime(data: bytes) -> str | None:
    """Validate image binary signature via magic bytes (JPEG, PNG, WebP only)."""
    if len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


async def read_and_validate_image(
    upload: UploadFile,
    *,
    max_bytes: int = 5 * 1024 * 1024,
) -> tuple[bytes, str]:
    """Stream upload in 64KB chunks, enforce max_bytes (413) and magic bytes (415)."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise_api_error(
                413,
                ErrorCode.BAD_REQUEST,
                f"Image exceeds maximum allowed size of {max_bytes} bytes",
            )
        chunks.append(chunk)

    if total == 0:
        raise_api_error(400, ErrorCode.VALIDATION_ERROR, "Uploaded image file is empty")

    raw = b"".join(chunks)
    mime = detect_image_mime(raw)
    if mime is None:
        raise_api_error(
            415,
            ErrorCode.BAD_REQUEST,
            "Unsupported image format; only JPEG, PNG, and WebP binaries are accepted",
        )
    return raw, mime
