import hashlib
import hmac
import re

_VN_PHONE_RE = re.compile(r"^0[35789]\d{8}$")


def normalize_vn_phone(raw_phone: str) -> str:
    """Normalize Vietnamese mobile number to 10-digit leading-0 format."""
    cleaned = re.sub(r"[\s.\-()]+", "", raw_phone.strip())
    if cleaned.startswith("+84"):
        cleaned = "0" + cleaned[3:]
    elif cleaned.startswith("84") and len(cleaned) == 11:
        cleaned = "0" + cleaned[2:]
    if not _VN_PHONE_RE.match(cleaned):
        raise ValueError(f"Invalid Vietnamese phone number format: {raw_phone!r}")
    return cleaned


def compute_phone_hmac(raw_phone: str, hmac_key: str) -> str:
    """Compute deterministic HMAC-SHA256 for phone lookup (BVDLCN 91/2025)."""
    if not hmac_key:
        raise ValueError("PII_HMAC_KEY must not be empty")
    normalized = normalize_vn_phone(raw_phone)
    return hmac.new(
        hmac_key.encode("utf-8"),
        normalized.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
