"""Deterministic digital receipt signature helper (HMAC-SHA256).

Provides tamper-evident signing and verification for omnichannel order receipts
(Storefront, Web POS, BOPIS) without external PKI dependencies.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from typing import Any

SIGNATURE_VERSION = "v1"


def _canonical_payload(
    *,
    order_code: str,
    total_vnd: int,
    warehouse_code: str,
    paid_at_iso: str,
    channel: str,
) -> bytes:
    payload: dict[str, Any] = {
        "v": SIGNATURE_VERSION,
        "order_code": order_code,
        "total_vnd": int(total_vnd),
        "warehouse_code": warehouse_code,
        "paid_at_iso": paid_at_iso,
        "channel": channel,
    }
    return json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")


def sign_order_receipt(
    *,
    order_code: str,
    total_vnd: int,
    warehouse_code: str,
    paid_at_iso: str,
    channel: str,
    secret_key: str,
) -> str:
    """Return a versioned HMAC-SHA256 receipt signature string."""
    if not secret_key:
        raise ValueError("secret_key must not be empty")
    body = _canonical_payload(
        order_code=order_code,
        total_vnd=total_vnd,
        warehouse_code=warehouse_code,
        paid_at_iso=paid_at_iso,
        channel=channel,
    )
    digest = hmac.new(secret_key.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return f"{SIGNATURE_VERSION}:{digest}"


def verify_order_receipt(
    *,
    signature: str,
    order_code: str,
    total_vnd: int,
    warehouse_code: str,
    paid_at_iso: str,
    channel: str,
    secret_key: str,
) -> bool:
    """Verify a receipt signature in constant time."""
    if not signature or not secret_key:
        return False
    expected = sign_order_receipt(
        order_code=order_code,
        total_vnd=total_vnd,
        warehouse_code=warehouse_code,
        paid_at_iso=paid_at_iso,
        channel=channel,
        secret_key=secret_key,
    )
    return hmac.compare_digest(signature, expected)
