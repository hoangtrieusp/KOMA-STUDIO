"""Business logic service for reviews, CMS and marketing tracking/affiliate."""

from __future__ import annotations

import logging
import math
from urllib.parse import quote
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode

from app.core.deps import CurrentUser, raise_api_error
from app.modules.ai_inference.schemas import AbsaPredictRequest
from app.modules.ai_inference.service import predict_review_absa
from app.modules.reviews_cms import repo
from app.modules.reviews_cms.schemas import (
    AffiliateMeResponse,
    AspectSummaryItem,
    AspectSummaryResponse,
    ModulePingResponse,
    NewsletterSubscribeRequest,
    NewsletterSubscribeResponse,
    NewsletterUnsubscribeRequest,
    NewsletterUnsubscribeResponse,
    ReviewCreateRequest,
    ReviewCreateResponse,
    ReviewItem,
    ReviewListResponse,
    TrackingEventRequest,
    TrackingEventResponse,
)

MAX_PAGE_SIZE = 50
logger = logging.getLogger(__name__)


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


def referral_link(code: str) -> str:
    """Path only: the web app prefixes its own origin."""
    return f"/?ref={quote(code, safe='')}&utm_source=affiliate"


_VI_SURNAMES: tuple[str, ...] = (
    "Nguyễn",
    "Trần",
    "Lê",
    "Phạm",
    "Hoàng",
    "Huỳnh",
    "Phan",
    "Vũ",
    "Võ",
    "Đặng",
    "Bùi",
    "Đỗ",
    "Hồ",
    "Ngô",
    "Dương",
    "Lý",
)
_VI_INITIALS: tuple[str, ...] = ("M", "T", "H", "Q", "A", "L", "N", "K", "P", "D", "V", "G")


def mask_review_author(email: str | None, seed: str | None = None) -> str:
    """Return a privacy-safe, realistic Vietnamese masked reviewer name (never uniform kh***)."""
    if not email or "@" not in email:
        return "Khách hàng"
    local = email.split("@", 1)[0].strip()
    if local.lower().startswith("khachhang") or local.lower().startswith("kh"):
        key = f"{email}:{seed or ''}"
        digest = sum((idx + 1) * ord(ch) for idx, ch in enumerate(key))
        surname = _VI_SURNAMES[digest % len(_VI_SURNAMES)]
        initial = _VI_INITIALS[(digest // len(_VI_SURNAMES)) % len(_VI_INITIALS)]
        return f"{surname} {initial}***"
    if len(local) <= 2:
        return f"{local[0]}***"
    return f"{local[0]}***{local[-1]}"


def _is_repeated_phrase_spam(comment: str) -> bool:
    import re

    words = re.findall(r"\w+", comment.lower())
    if len(words) < 8:
        return False
    for n in (4, 5, 6, 7, 8):
        for i in range(len(words) - 2 * n + 1):
            if words[i : i + n] == words[i + n : i + 2 * n]:
                return True
    grams5 = [" ".join(words[i : i + 5]) for i in range(len(words) - 4)]
    return any(grams5.count(g) >= 3 for g in set(grams5))


async def list_product_reviews(
    pool: asyncpg.Pool,
    *,
    product_id: UUID,
    page: int,
    page_size: int,
) -> ReviewListResponse:
    page = max(1, page)
    page_size = min(max(1, page_size), MAX_PAGE_SIZE)
    offset = (page - 1) * page_size
    async with pool.acquire() as conn:
        total = await repo.count_reviews(conn, product_id)
        rows = await repo.list_reviews(conn, product_id, page_size, offset)
    total_int = total
    return ReviewListResponse(
        items=[
            ReviewItem(
                id=r["id"],
                product_id=r["product_id"],
                rating=int(r["rating"]),
                comment=r["comment"],
                verified_purchase=bool(r["verified_purchase"]),
                author_masked=mask_review_author(r["email"], str(r["id"])),
                created_at=r["created_at"].isoformat(timespec="seconds"),
            )
            for r in rows
        ],
        page=page,
        page_size=page_size,
        total=total_int,
        total_pages=math.ceil(total_int / page_size) if total_int else 0,
    )


async def create_review(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser,
    product_id: UUID,
    payload: ReviewCreateRequest,
) -> ReviewCreateResponse:
    comment = payload.comment.strip()
    if _is_repeated_phrase_spam(comment):
        raise_api_error(
            422,
            ErrorCode.VALIDATION_ERROR,
            "Nội dung đánh giá có cụm từ lặp bất thường. Vui lòng viết nhận xét ngắn gọn hơn.",
        )
    async with pool.acquire() as conn:
        async with conn.transaction():
            if not await repo.product_is_active(conn, product_id):
                raise_api_error(404, ErrorCode.NOT_FOUND, "Sản phẩm không tồn tại.")
            order_id = await repo.find_purchase_order(
                conn, user.user_id, product_id, payload.order_id
            )
            if order_id is None:
                raise_api_error(
                    403, ErrorCode.FORBIDDEN, "Chỉ khách đã mua sản phẩm mới được đánh giá."
                )
            await repo.lock_review(conn, user.user_id, product_id)
            if await repo.has_review(conn, user.user_id, product_id):
                raise_api_error(409, ErrorCode.CONFLICT, "Bạn đã đánh giá sản phẩm này.")
            review_id = await repo.insert_review(
                conn,
                product_id=product_id,
                user_id=user.user_id,
                order_id=order_id,
                rating=payload.rating,
                comment=comment,
            )
    if comment:
        await _score_review(pool, review_id=review_id, product_id=product_id, text=comment)
    return ReviewCreateResponse(
        id=review_id,
        product_id=product_id,
        rating=payload.rating,
        verified_purchase=True,
        is_approved=True,
    )


async def _score_review(
    pool: asyncpg.Pool, *, review_id: UUID, product_id: UUID, text: str
) -> None:
    """Best effort M5 scoring: the review is already committed and must survive a failure."""
    try:
        await predict_review_absa(
            pool,
            AbsaPredictRequest(text=text, review_id=review_id, product_id=product_id, persist=True),
        )
    except Exception:
        logger.warning("M5 scoring failed for review %s", review_id, exc_info=True)


async def product_aspect_summary(pool: asyncpg.Pool, product_id: UUID) -> AspectSummaryResponse:
    async with pool.acquire() as conn:
        stats = await repo.review_stats(conn, product_id)
        rows = await repo.aspect_rows(conn, product_id)
    return AspectSummaryResponse(
        product_id=product_id,
        average_rating=round(float(stats["avg_rating"]), 2)
        if stats and stats["avg_rating"] is not None
        else None,
        review_count=int(stats["n"]) if stats else 0,
        aspects=[
            AspectSummaryItem(
                aspect_key=r["aspect_key"],
                n_active=int(r["n_active"]),
                n_neg=int(r["n_neg"]),
                n_neu=int(r["n_neu"]),
                n_pos=int(r["n_pos"]),
                eb_neg_rate=float(r["eb_neg_rate"]),
                qc_alert_level=r["qc_alert_level"],
            )
            for r in rows
        ],
    )


_CANONICAL_EVENT_TYPE: dict[str, str] = {
    "page_view": "PAGE_VIEW",
    "product_view": "VIEW_PRODUCT",
    "view_product": "VIEW_PRODUCT",
    "click": "CLICK",
    "add_to_cart": "ADD_TO_CART",
    "begin_checkout": "CHECKOUT",
    "checkout": "CHECKOUT",
    "purchase": "PURCHASE",
}


def normalize_event_type(raw: str) -> str:
    """Normalize incoming tracking event types to canonical UPPERCASE keys."""
    key = raw.strip().lower()
    return _CANONICAL_EVENT_TYPE.get(key, raw.strip().upper())


async def record_tracking_event(
    pool: asyncpg.Pool,
    *,
    user: CurrentUser | None,
    payload: TrackingEventRequest,
    ip_hmac: str,
) -> TrackingEventResponse:
    event_data = payload.model_dump()
    event_data["event_type"] = normalize_event_type(str(event_data["event_type"]))
    try:
        async with pool.acquire() as conn:
            event_id = await repo.insert_event(
                conn,
                user_id=user.user_id if user else None,
                ip_hmac=ip_hmac,
                **event_data,
            )
    except asyncpg.ForeignKeyViolationError:
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Unknown variant_id")
    return TrackingEventResponse(ok=True, event_id=event_id)


async def my_affiliate(pool: asyncpg.Pool, user: CurrentUser) -> AffiliateMeResponse:
    async with pool.acquire() as conn:
        partner = await repo.get_partner(conn, user.user_id)
        if partner is None:
            return AffiliateMeResponse()
        totals = await repo.commission_totals(conn, partner["id"])
    by_status = {r["status"]: int(r["total"]) for r in totals}
    return AffiliateMeResponse(
        partner_id=partner["id"],
        code=partner["code"],
        display_name=partner["display_name"],
        commission_rate_bps=int(partner["commission_rate_bps"]),
        status=str(partner["status"]),
        pending_commission_vnd=by_status.get("PENDING", 0),
        approved_commission_vnd=by_status.get("APPROVED", 0),
        paid_commission_vnd=by_status.get("PAID", 0),
        order_count=sum(int(r["orders"]) for r in totals),
        referral_link=referral_link(partner["code"]) if partner["status"] == "ACTIVE" else None,
    )


async def subscribe_newsletter(
    pool: asyncpg.Pool,
    *,
    payload: NewsletterSubscribeRequest,
    ip_hmac: str,
) -> NewsletterSubscribeResponse:
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@", 1)[-1]:
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Địa chỉ email không hợp lệ.")
    if not payload.marketing_opt_in:
        raise_api_error(
            422,
            ErrorCode.VALIDATION_ERROR,
            "Cần đồng ý nhận thông tin khuyến mãi theo quy định bảo vệ dữ liệu cá nhân.",
        )
    try:
        async with pool.acquire() as conn:
            sub_id = await repo.insert_newsletter_subscriber(
                conn,
                email=email,
                marketing_opt_in=True,
                ip_hmac=ip_hmac,
            )
    except asyncpg.UniqueViolationError:
        raise_api_error(409, ErrorCode.CONFLICT, "Email này đã đăng ký nhận bản tin.")
    return NewsletterSubscribeResponse(id=sub_id, email=email, subscribed=True)


async def unsubscribe_newsletter(
    pool: asyncpg.Pool,
    *,
    payload: NewsletterUnsubscribeRequest,
) -> NewsletterUnsubscribeResponse:
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@", 1)[-1]:
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Địa chỉ email không hợp lệ.")
    async with pool.acquire() as conn:
        await repo.unsubscribe_newsletter_subscriber(conn, email=email)
    return NewsletterUnsubscribeResponse(email=email, unsubscribed=True)
