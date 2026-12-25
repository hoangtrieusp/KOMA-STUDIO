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


async def send_post_purchase_email(
    *,
    to_email: str,
    subject: str,
    text_content: str,
) -> bool:
    """Send a post-purchase care email via Brevo HTTP API. Best effort: never raises."""
    api_key, sender = _setting("brevo_api_key"), _setting("brevo_sender_email")
    if not api_key or not sender:
        logger.info("Brevo not configured; skipped post-purchase email to %s", to_email)
        return False
    body = {
        "sender": {"email": sender, "name": _setting("brevo_sender_name") or "KOMA STUDIO"},
        "to": [{"email": to_email}],
        "subject": subject,
        "textContent": text_content,
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(
                "https://api.brevo.com/v3/smtp/email", json=body, headers={"api-key": api_key}
            )
            res.raise_for_status()
    except Exception as exc:
        logger.warning("Post-purchase email failed: %s", type(exc).__name__)
        return False
    return True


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


async def send_password_reset_email(
    *,
    to_email: str,
    reset_url: str,
    ttl_minutes: int = 15,
) -> bool:
    """Send a single-use password reset link via Brevo HTTP API. Best effort: never raises."""
    api_key, sender = _setting("brevo_api_key"), _setting("brevo_sender_email")
    if not api_key or not sender:
        logger.info("Brevo not configured; skipped password reset email")
        return False
    body = {
        "sender": {"email": sender, "name": _setting("brevo_sender_name") or "KOMA STUDIO"},
        "to": [{"email": to_email}],
        "subject": "KOMA STUDIO — Yêu cầu đặt lại mật khẩu tài khoản",
        "textContent": (
            "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản KOMA STUDIO của bạn.\n\n"
            f"Nhấn vào liên kết sau để đặt mật khẩu mới (có hiệu lực trong {ttl_minutes} phút, "
            "chỉ sử dụng 1 lần):\n"
            f"{reset_url}\n\n"
            "Nếu bạn không gửi yêu cầu này, hãy bỏ qua email — "
            "mật khẩu hiện tại của bạn vẫn an toàn."
        ),
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.post(
                "https://api.brevo.com/v3/smtp/email", json=body, headers={"api-key": api_key}
            )
            res.raise_for_status()
    except Exception as exc:
        logger.warning("Password reset email failed: %s", type(exc).__name__)
        return False
    return True
