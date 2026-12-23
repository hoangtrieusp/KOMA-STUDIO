"""Order confirmation via Brevo HTTP API. Best effort: never raises."""

import logging

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def _setting(name: str) -> str:
    raw = getattr(get_settings(), name, None)  # None until SV1 declares the field
    if raw is None:
        return ""
    return raw.get_secret_value() if hasattr(raw, "get_secret_value") else str(raw)


async def send_order_confirmation(*, to_email: str, order_code: str, total_vnd: int) -> bool:
    api_key, sender = _setting("brevo_api_key"), _setting("brevo_sender_email")
    if not api_key or not sender:
        logger.info("Brevo not configured; skipped confirmation for %s", order_code)
        return False
    amount = f"{total_vnd:,}".replace(",", ".")
    body = {
        "sender": {"email": sender, "name": "KOMA STUDIO"},
        "to": [{"email": to_email}],
        "subject": f"KOMA STUDIO - Đã nhận thanh toán đơn {order_code}",
        "textContent": f"Đơn {order_code} đã thanh toán {amount} VND. Cảm ơn bạn!",
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(
                "https://api.brevo.com/v3/smtp/email", json=body, headers={"api-key": api_key}
            )
            res.raise_for_status()
    except Exception as exc:  # a mail failure must never affect a confirmed payment
        logger.warning("Confirmation email failed for %s: %s", order_code, type(exc).__name__)
        return False
    return True
