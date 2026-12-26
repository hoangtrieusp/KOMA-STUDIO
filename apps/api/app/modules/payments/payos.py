"""payOS signing + HTTP gateway (no SQL, no business state).

Docs: https://payos.vn/docs/tich-hop-webhook/kiem-tra-du-lieu-voi-signature/
      https://payos.vn/docs/api/
"""

import json
from typing import Any

import httpx
from koma_contracts import ErrorCode

from app.core.deps import raise_api_error
from app.core.security import compute_s2s_signature, verify_constant_time

PAYOS_BASE_URL = "https://api-merchant.payos.vn"
_HEX = frozenset("0123456789abcdef")


def _value(v: Any) -> str:
    if v is None or v in ("null", "undefined"):
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, list):
        items = [dict(sorted(i.items())) if isinstance(i, dict) else i for i in v]
        return json.dumps(items, ensure_ascii=False, separators=(",", ":"))
    if isinstance(v, dict):
        return json.dumps(dict(sorted(v.items())), ensure_ascii=False, separators=(",", ":"))
    return str(v)


def signing_string(data: dict[str, Any]) -> str:
    return "&".join(f"{k}={_value(data[k])}" for k in sorted(data))


def sign(data: dict[str, Any], checksum_key: str) -> str:
    return compute_s2s_signature(signing_string(data).encode("utf-8"), checksum_key)


def verify(data: dict[str, Any], signature: str, checksum_key: str) -> bool:
    # Shape check first: compare_digest raises TypeError on non-ASCII str.
    if len(signature) != 64 or not set(signature) <= _HEX or not checksum_key:
        return False
    return verify_constant_time(signature, sign(data, checksum_key))


async def create_payment_link(
    *,
    client_id: str,
    api_key: str,
    checksum_key: str,
    order_code: int,
    amount_vnd: int,
    description: str,
    return_url: str,
    cancel_url: str,
    expired_at: int,
) -> dict[str, Any]:
    signed = {
        "amount": amount_vnd,
        "cancelUrl": cancel_url,
        "description": description,
        "orderCode": order_code,
        "returnUrl": return_url,
    }
    body = {**signed, "expiredAt": expired_at, "signature": sign(signed, checksum_key)}
    try:
        async with httpx.AsyncClient(base_url=PAYOS_BASE_URL, timeout=10.0) as client:
            res = await client.post(
                "/v2/payment-requests",
                json=body,
                headers={"x-client-id": client_id, "x-api-key": api_key},
            )
            res.raise_for_status()
            payload = res.json()
        data = payload["data"]
        ok = (
            payload["code"] == "00"
            and int(data["amount"]) == amount_vnd
            and int(data["orderCode"]) == order_code
            and data["checkoutUrl"]
        )
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        ok = False
    if not ok:
        # Never echo the upstream body: it carries bank account numbers.
        raise_api_error(503, ErrorCode.UPSTREAM_UNAVAILABLE, "payOS could not create the link")
    return data


async def cancel_payment_link(
    *,
    client_id: str,
    api_key: str,
    order_code: int,
    cancellation_reason: str = "Customer cancelled payment",
) -> bool:
    """Best-effort payOS payment link cancellation. Never raises on upstream errors."""
    try:
        async with httpx.AsyncClient(base_url=PAYOS_BASE_URL, timeout=8.0) as client:
            res = await client.post(
                f"/v2/payment-requests/{order_code}/cancel",
                json={"cancellationReason": cancellation_reason[:120]},
                headers={"x-client-id": client_id, "x-api-key": api_key},
            )
            return res.status_code < 400
    except httpx.HTTPError:
        return False


async def get_payment_link_info(
    *,
    client_id: str,
    api_key: str,
    order_code: int,
) -> dict[str, Any] | None:
    """Query live payOS payment link status for PENDING_PAYMENT reconciliation.

    Returns the upstream `data` dict (status, amount, amountPaid, ...) or None on error.
    """
    try:
        async with httpx.AsyncClient(base_url=PAYOS_BASE_URL, timeout=8.0) as client:
            res = await client.get(
                f"/v2/payment-requests/{order_code}",
                headers={"x-client-id": client_id, "x-api-key": api_key},
            )
            if res.status_code >= 400:
                return None
            payload = res.json()
        if payload.get("code") != "00" or not isinstance(payload.get("data"), dict):
            return None
        return payload["data"]
    except (httpx.HTTPError, ValueError, TypeError):
        return None
