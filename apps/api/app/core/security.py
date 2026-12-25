import hashlib
import hmac
import ipaddress
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# OWASP 19 MiB Argon2id profile (safe under Render Free 512 MB RAM ceiling)
_PH = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
_JWT_ALGORITHM = "HS256"


def verify_constant_time(provided: str | None, expected: str) -> bool:
    if not provided or not expected:
        return False
    return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))


def compute_s2s_signature(payload: bytes, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()


def verify_s2s_signature(payload: bytes, provided_sig: str | None, secret: str) -> bool:
    if not provided_sig or not secret:
        return False
    expected = compute_s2s_signature(payload, secret)
    return hmac.compare_digest(provided_sig, expected)


def compute_ip_hmac(raw_ip: str, ip_hmac_key: str) -> str:
    """Hash IP subnet (/24 for IPv4, /48 for IPv6) with HMAC-SHA256 (never hash raw IP)."""
    addr = ipaddress.ip_address(raw_ip.strip())
    if isinstance(addr, ipaddress.IPv4Address):
        network = ipaddress.ip_network(f"{addr}/24", strict=False)
    else:
        network = ipaddress.ip_network(f"{addr}/48", strict=False)
    return hmac.new(
        ip_hmac_key.encode("utf-8"),
        str(network).encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def hash_password(plain_password: str) -> str:
    """Hash a password with Argon2id (OWASP recommended parameters)."""
    return _PH.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify an Argon2id password hash; rejects locked (`!...`) or malformed hashes."""
    if not plain_password or not password_hash or password_hash.startswith("!"):
        return False
    try:
        return _PH.verify(password_hash, plain_password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def create_access_token(
    *,
    user_id: UUID,
    role: str,
    branch_id: UUID | None,
    token_version: int,
    secret: str,
    ttl_minutes: int = 15,
) -> str:
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "role": role,
        "branch_id": str(branch_id) if branch_id else None,
        "tv": token_version,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl_minutes)).timestamp()),
        "type": "access",
    }
    return jwt.encode(payload, secret, algorithm=_JWT_ALGORITHM)


def decode_access_token(token: str, secret: str) -> dict[str, Any] | None:
    try:
        payload = jwt.decode(token, secret, algorithms=[_JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None
    if payload.get("type") != "access" or not payload.get("sub"):
        return None
    return payload


def generate_refresh_token() -> tuple[str, str]:
    """Return (raw_token, sha256_hex_hash) for HttpOnly cookie + DB storage."""
    raw = secrets.token_urlsafe(48)
    return raw, hash_refresh_token(raw)


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def password_hash_fingerprint(password_hash: str) -> str:
    """Short non-reversible fingerprint binding a reset token to the current password."""
    return hashlib.sha256(password_hash.encode("utf-8")).hexdigest()[:16]


def create_password_reset_token(
    *,
    user_id: UUID,
    token_version: int,
    password_hash: str,
    secret: str,
    ttl_minutes: int = 15,
) -> str:
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "tv": token_version,
        "ph": password_hash_fingerprint(password_hash),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl_minutes)).timestamp()),
        "type": "password_reset",
    }
    return jwt.encode(payload, f"{secret}:pwd-reset", algorithm=_JWT_ALGORITHM)


def decode_password_reset_token(token: str, secret: str) -> dict[str, Any] | None:
    try:
        payload = jwt.decode(token, f"{secret}:pwd-reset", algorithms=[_JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None
    if payload.get("type") != "password_reset" or not payload.get("sub") or not payload.get("ph"):
        return None
    return payload
