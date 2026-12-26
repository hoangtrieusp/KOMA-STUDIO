"""Vietnam VAT rate transition helpers (Law 48/2024/QH15 & NQ 204/2025/QH15).

The temporary 8% reduced VAT rate expires on 2026-12-31 23:59:59+07:00 and
reverts to the standard 10% rate on 2027-01-01 00:00:00+07:00.
"""

from datetime import UTC, datetime, timedelta, timezone

VN_TZ = timezone(timedelta(hours=7))
VAT_TRANSITION_AT = datetime(2027, 1, 1, 0, 0, 0, tzinfo=VN_TZ)
REDUCED_VAT_RATE = 0.08
STANDARD_VAT_RATE = 0.10


def get_effective_vat_rate(at: datetime | None = None) -> float:
    """Return authoritative Vietnam VAT rate by invoice / transfer timestamp."""
    ts = at if at is not None else datetime.now(UTC)
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=VN_TZ)
    return STANDARD_VAT_RATE if ts >= VAT_TRANSITION_AT else REDUCED_VAT_RATE


def extract_vat_amount(gross_vnd: int, vat_rate: float) -> int:
    """Extract VAT component from a VAT-inclusive VND amount."""
    if gross_vnd <= 0 or vat_rate <= 0:
        return 0
    return int(round(gross_vnd * vat_rate / (1.0 + vat_rate)))
