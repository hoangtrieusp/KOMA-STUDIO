from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from koma_contracts import ErrorCode, ErrorEnvelope

from app.core.deps import (
    CurrentUser,
    get_client_ip_hmac,
    get_current_user,
    get_db_pool,
    raise_api_error,
)
from app.core.rate_limit import BoundedRateLimiter, create_rate_limiter
from app.modules.reviews_cms.schemas import (
    AffiliateMeResponse,
    AspectSummaryResponse,
    ModulePingResponse,
    NewsletterSubscribeRequest,
    NewsletterSubscribeResponse,
    NewsletterUnsubscribeRequest,
    NewsletterUnsubscribeResponse,
    ReviewCreateRequest,
    ReviewCreateResponse,
    ReviewListResponse,
    TrackingEventRequest,
    TrackingEventResponse,
)
from app.modules.reviews_cms.service import (
    create_review,
    get_ping_payload,
    list_product_reviews,
    my_affiliate,
    product_aspect_summary,
    record_tracking_event,
    subscribe_newsletter,
    unsubscribe_newsletter,
)

router = APIRouter(prefix="/reviews-cms", tags=["reviews_cms"])

_events_rate_limit = create_rate_limiter(
    key_prefix="reviews_events", max_requests=120, window_seconds=60
)
_write_rate_limit = create_rate_limiter(
    key_prefix="reviews_write", max_requests=30, window_seconds=60
)
# Backstop for spoofed X-Forwarded-For headers, which defeat the per-IP bucket.
_events_global = BoundedRateLimiter(max_requests=3000, window_seconds=60, max_keys=1)


async def _events_global_limit() -> None:
    allowed, retry_after = _events_global.check("all")
    if not allowed:
        raise_api_error(
            429,
            ErrorCode.RATE_LIMITED,
            "Too many requests; please retry later",
            retry_after_sec=retry_after,
        )


async def _optional_user(
    request: Request, pool: Annotated[asyncpg.Pool, Depends(get_db_pool)]
) -> CurrentUser | None:
    """Attribute the event when the session is valid; otherwise treat as anonymous."""
    try:
        return await get_current_user(request, pool)
    except HTTPException:
        return None


@router.get(
    "/ping",
    operation_id="reviews_cms_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("reviews_cms")


@router.get(
    "/products/{product_id}/reviews",
    operation_id="reviews_list_product",
    response_model=ReviewListResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def list_reviews_endpoint(
    product_id: UUID,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> ReviewListResponse:
    return await list_product_reviews(pool, product_id=product_id, page=page, page_size=page_size)


@router.post(
    "/products/{product_id}/reviews",
    operation_id="reviews_create_product",
    response_model=ReviewCreateResponse,
    status_code=201,
    dependencies=[Depends(_write_rate_limit)],
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def create_review_endpoint(
    product_id: UUID,
    payload: ReviewCreateRequest,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> ReviewCreateResponse:
    return await create_review(pool, user=user, product_id=product_id, payload=payload)


@router.get(
    "/products/{product_id}/aspect-summary",
    operation_id="reviews_aspect_summary",
    response_model=AspectSummaryResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def aspect_summary_endpoint(
    product_id: UUID,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AspectSummaryResponse:
    return await product_aspect_summary(pool, product_id)


@router.post(
    "/events",
    operation_id="reviews_track_event",
    response_model=TrackingEventResponse,
    status_code=201,
    dependencies=[Depends(_events_rate_limit), Depends(_events_global_limit)],
    responses={429: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def track_event_endpoint(
    payload: TrackingEventRequest,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    ip_hmac: Annotated[str, Depends(get_client_ip_hmac)],
    user: Annotated[CurrentUser | None, Depends(_optional_user)],
) -> TrackingEventResponse:
    return await record_tracking_event(pool, user=user, payload=payload, ip_hmac=ip_hmac)


@router.get(
    "/affiliates/me",
    operation_id="reviews_affiliate_me",
    response_model=AffiliateMeResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def affiliate_me_endpoint(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AffiliateMeResponse:
    return await my_affiliate(pool, user)


@router.post(
    "/newsletter/subscribe",
    operation_id="reviews_subscribe_newsletter",
    response_model=NewsletterSubscribeResponse,
    status_code=201,
    dependencies=[Depends(_write_rate_limit)],
    responses={
        409: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def subscribe_newsletter_endpoint(
    payload: NewsletterSubscribeRequest,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    ip_hmac: Annotated[str, Depends(get_client_ip_hmac)],
) -> NewsletterSubscribeResponse:
    return await subscribe_newsletter(pool, payload=payload, ip_hmac=ip_hmac)


@router.post(
    "/newsletter/unsubscribe",
    operation_id="reviews_unsubscribe_newsletter",
    response_model=NewsletterUnsubscribeResponse,
    status_code=200,
    dependencies=[Depends(_write_rate_limit)],
    responses={
        422: {"model": ErrorEnvelope},
        429: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def unsubscribe_newsletter_endpoint(
    payload: NewsletterUnsubscribeRequest,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> NewsletterUnsubscribeResponse:
    return await unsubscribe_newsletter(pool, payload=payload)