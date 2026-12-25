from typing import Annotated, Literal
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, File, Form, Header, Query, Request, Response, UploadFile
from koma_contracts import ErrorCode, ErrorEnvelope, UserRole
from pydantic import ValidationError

from app.core.deps import CurrentUser, get_db_pool, raise_api_error, require_roles
from app.core.rate_limit import create_rate_limiter
from app.modules.admin_ops.marketplace import (
    export_marketplace_catalog,
    get_marketplace_payouts,
    import_marketplace_orders_csv,
    process_marketplace_webhook_order,
    simulate_marketplace_webhook_order,
    verify_marketplace_webhook_signature,
)
from app.modules.admin_ops.schemas import (
    AdminAffiliateListResponse,
    AdminAffiliateStatusUpdateRequest,
    AdminAffiliateStatusUpdateResponse,
    AdminDashboardSummaryResponse,
    AdminMutationResponse,
    AdminOrderListResponse,
    AdminOrderStatusUpdateRequest,
    AdminOrderStatusUpdateResponse,
    AdminProductCreateRequest,
    AdminProductListResponse,
    AdminProductUpdateRequest,
    AdminReturnListResponse,
    AdminReturnReviewRequest,
    AdminReturnReviewResponse,
    AdminVariantCreateRequest,
    AdminVariantUpdateRequest,
    AdminVoucherListResponse,
    AdminVoucherStatusUpdateRequest,
    AdminVoucherStatusUpdateResponse,
    AffiliateCreateRequest,
    AffiliateCreateResponse,
    AnomalyAlertListResponse,
    AnomalyTriageRequest,
    AnomalyTriageResponse,
    AuditEventListResponse,
    MarketplaceChannel,
    MarketplaceOrderImportResponse,
    MarketplacePayoutResponse,
    MarketplaceWebhookOrderRequest,
    MarketplaceWebhookOrderResponse,
    ModulePingResponse,
    PostPurchaseNotificationItem,
    PostPurchaseNotificationListResponse,
    PostPurchaseNotificationSendRequest,
    QcAlertListResponse,
    VoucherCreateRequest,
    VoucherCreateResponse,
)
from app.modules.admin_ops.service import (
    create_admin_product,
    create_admin_variant,
    create_affiliate,
    create_voucher,
    get_admin_dashboard_summary,
    get_ping_payload,
    list_admin_orders,
    list_admin_products,
    list_admin_returns,
    list_affiliates,
    list_anomaly_alerts,
    list_audit_events,
    list_post_purchase_notifications,
    list_qc_alerts,
    list_vouchers,
    review_admin_return,
    send_post_purchase_notification,
    triage_anomaly_alert,
    update_admin_order_status,
    update_admin_product,
    update_admin_variant,
    update_affiliate_status,
    update_voucher_status,
)

router = APIRouter(prefix="/admin", tags=["admin_ops"])

_admin_only = require_roles(UserRole.SUPER_ADMIN)
# Managers are limited to their own branch inside the service.
_managers = require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER)


@router.get(
    "/ping",
    operation_id="admin_ops_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return get_ping_payload("admin_ops")


@router.get(
    "/dashboard-summary",
    operation_id="admin_dashboard_summary",
    response_model=AdminDashboardSummaryResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def admin_dashboard_summary_endpoint(
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    days: Annotated[int, Query(ge=1, le=90)] = 7,
) -> AdminDashboardSummaryResponse:
    return await get_admin_dashboard_summary(pool, user=user, days=days)


@router.get(
    "/anomaly-alerts",
    operation_id="admin_anomaly_alerts_list",
    response_model=AnomalyAlertListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def anomaly_alerts_endpoint(
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    status: Annotated[str | None, Query(pattern="^(OPEN|CONFIRMED|FALSE_POSITIVE)$")] = None,
    severity: Annotated[str | None, Query(pattern="^(LOW|MEDIUM|HIGH|CRITICAL)$")] = None,
    warehouse_id: Annotated[UUID | None, Query()] = None,
) -> AnomalyAlertListResponse:
    return await list_anomaly_alerts(
        pool,
        user=user,
        page=page,
        page_size=page_size,
        status=status,
        severity=severity,
        warehouse_id=warehouse_id,
    )


@router.patch(
    "/anomaly-alerts/{alert_id}/triage",
    operation_id="admin_anomaly_alert_triage",
    response_model=AnomalyTriageResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def anomaly_triage_endpoint(
    alert_id: UUID,
    payload: AnomalyTriageRequest,
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AnomalyTriageResponse:
    return await triage_anomaly_alert(pool, user=user, alert_id=alert_id, payload=payload)


@router.get(
    "/qc-alerts",
    operation_id="admin_qc_alerts_list",
    response_model=QcAlertListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def qc_alerts_endpoint(
    _user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    level: Annotated[str | None, Query(pattern="^(MEDIUM|HIGH)$")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> QcAlertListResponse:
    return await list_qc_alerts(pool, level=level, limit=limit)


@router.get(
    "/audit-events",
    operation_id="admin_audit_events_list",
    response_model=AuditEventListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def audit_events_endpoint(
    _user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    action: Annotated[str | None, Query(max_length=120, pattern="^[A-Za-z0-9_.-]+$")] = None,
) -> AuditEventListResponse:
    return await list_audit_events(pool, page=page, page_size=page_size, action=action)


@router.get(
    "/vouchers",
    operation_id="admin_vouchers_list",
    response_model=AdminVoucherListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def list_vouchers_endpoint(
    _user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminVoucherListResponse:
    return await list_vouchers(pool)


@router.post(
    "/vouchers",
    operation_id="admin_voucher_create",
    response_model=VoucherCreateResponse,
    status_code=201,
    responses={
        400: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def create_voucher_endpoint(
    payload: VoucherCreateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> VoucherCreateResponse:
    return await create_voucher(pool, user=user, payload=payload)


@router.patch(
    "/vouchers/{voucher_id}/status",
    operation_id="admin_voucher_status_update",
    response_model=AdminVoucherStatusUpdateResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def update_voucher_status_endpoint(
    voucher_id: UUID,
    payload: AdminVoucherStatusUpdateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminVoucherStatusUpdateResponse:
    return await update_voucher_status(pool, user=user, voucher_id=voucher_id, payload=payload)


@router.get(
    "/affiliates",
    operation_id="admin_affiliates_list",
    response_model=AdminAffiliateListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def list_affiliates_endpoint(
    _user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminAffiliateListResponse:
    return await list_affiliates(pool)


@router.post(
    "/affiliates",
    operation_id="admin_affiliate_create",
    response_model=AffiliateCreateResponse,
    status_code=201,
    responses={
        403: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def create_affiliate_endpoint(
    payload: AffiliateCreateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AffiliateCreateResponse:
    return await create_affiliate(pool, user=user, payload=payload)


@router.patch(
    "/affiliates/{affiliate_id}/status",
    operation_id="admin_affiliate_status_update",
    response_model=AdminAffiliateStatusUpdateResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def update_affiliate_status_endpoint(
    affiliate_id: UUID,
    payload: AdminAffiliateStatusUpdateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminAffiliateStatusUpdateResponse:
    return await update_affiliate_status(
        pool, user=user, affiliate_id=affiliate_id, payload=payload
    )


# --- Admin Orders & Returns ---
@router.get(
    "/orders",
    operation_id="admin_orders_list",
    response_model=AdminOrderListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def admin_orders_list_endpoint(
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    status: Annotated[str | None, Query(max_length=40)] = None,
    payment_status: Annotated[str | None, Query(max_length=40)] = None,
    channel: Annotated[str | None, Query(max_length=20)] = None,
    warehouse_id: Annotated[UUID | None, Query()] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
) -> AdminOrderListResponse:
    return await list_admin_orders(
        pool,
        user=user,
        page=page,
        page_size=page_size,
        status=status,
        payment_status=payment_status,
        channel=channel,
        warehouse_id=warehouse_id,
        q=q,
    )


@router.patch(
    "/orders/{order_id}/status",
    operation_id="admin_order_status_update",
    response_model=AdminOrderStatusUpdateResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_order_status_endpoint(
    order_id: UUID,
    payload: AdminOrderStatusUpdateRequest,
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminOrderStatusUpdateResponse:
    return await update_admin_order_status(pool, user=user, order_id=order_id, payload=payload)


@router.get(
    "/returns",
    operation_id="admin_returns_list",
    response_model=AdminReturnListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def admin_returns_list_endpoint(
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    status: Annotated[str | None, Query(max_length=40)] = None,
    warehouse_id: Annotated[UUID | None, Query()] = None,
) -> AdminReturnListResponse:
    return await list_admin_returns(
        pool,
        user=user,
        page=page,
        page_size=page_size,
        status=status,
        warehouse_id=warehouse_id,
    )


@router.patch(
    "/returns/{return_id}/review",
    operation_id="admin_return_review",
    response_model=AdminReturnReviewResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_return_review_endpoint(
    return_id: UUID,
    payload: AdminReturnReviewRequest,
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminReturnReviewResponse:
    return await review_admin_return(pool, user=user, return_id=return_id, payload=payload)


# --- Admin Products & Variants CRUD ---
@router.get(
    "/products",
    operation_id="admin_products_list",
    response_model=AdminProductListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def admin_products_list_endpoint(
    _user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    q: Annotated[str | None, Query(max_length=100)] = None,
    is_active: Annotated[bool | None, Query()] = None,
    category_id: Annotated[UUID | None, Query()] = None,
) -> AdminProductListResponse:
    return await list_admin_products(
        pool,
        page=page,
        page_size=page_size,
        q=q,
        is_active=is_active,
        category_id=category_id,
    )


@router.post(
    "/products",
    operation_id="admin_product_create",
    response_model=AdminMutationResponse,
    status_code=201,
    responses={
        403: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_product_create_endpoint(
    payload: AdminProductCreateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminMutationResponse:
    return await create_admin_product(pool, user=user, payload=payload)


@router.patch(
    "/products/{product_id}",
    operation_id="admin_product_update",
    response_model=AdminMutationResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_product_update_endpoint(
    product_id: UUID,
    payload: AdminProductUpdateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminMutationResponse:
    return await update_admin_product(pool, user=user, product_id=product_id, payload=payload)


@router.post(
    "/products/{product_id}/variants",
    operation_id="admin_variant_create",
    response_model=AdminMutationResponse,
    status_code=201,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_variant_create_endpoint(
    product_id: UUID,
    payload: AdminVariantCreateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminMutationResponse:
    return await create_admin_variant(pool, user=user, product_id=product_id, payload=payload)


@router.patch(
    "/variants/{variant_id}",
    operation_id="admin_variant_update",
    response_model=AdminMutationResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_variant_update_endpoint(
    variant_id: UUID,
    payload: AdminVariantUpdateRequest,
    user: Annotated[CurrentUser, Depends(_admin_only)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> AdminMutationResponse:
    return await update_admin_variant(pool, user=user, variant_id=variant_id, payload=payload)


@router.get(
    "/marketplace/payouts",
    operation_id="admin_marketplace_payouts",
    response_model=MarketplacePayoutResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def admin_marketplace_payouts_endpoint(
    _user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    channel: Annotated[MarketplaceChannel | None, Query()] = None,
    days: Annotated[int, Query(ge=1, le=365)] = 30,
) -> MarketplacePayoutResponse:
    return await get_marketplace_payouts(pool, channel=channel, days=days)


@router.get(
    "/marketplace/catalog-export",
    operation_id="admin_marketplace_catalog_export",
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def admin_marketplace_catalog_export_endpoint(
    _user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    channel: Annotated[MarketplaceChannel, Query()] = "SHOPEE",
    fmt: Annotated[Literal["xlsx", "csv"], Query(alias="format")] = "xlsx",
    warehouse_code: Annotated[str, Query(max_length=32)] = "HUB-HCM",
) -> Response:
    content, media_type, filename = await export_marketplace_catalog(
        pool,
        channel=channel,
        fmt=fmt,
        warehouse_code=warehouse_code,
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.post(
    "/marketplace/orders/import",
    operation_id="admin_marketplace_orders_import",
    response_model=MarketplaceOrderImportResponse,
    responses={
        400: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_marketplace_orders_import_endpoint(
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    file: Annotated[UploadFile, File(...)],
    channel: Annotated[MarketplaceChannel, Form()] = "SHOPEE",
    warehouse_code: Annotated[str, Form()] = "HUB-HCM",
    dry_run: Annotated[bool, Form()] = False,
) -> MarketplaceOrderImportResponse:
    raw_bytes = await file.read()
    return await import_marketplace_orders_csv(
        pool,
        user=user,
        channel=channel,
        warehouse_code=warehouse_code,
        csv_bytes=raw_bytes,
        dry_run=dry_run,
    )


@router.post(
    "/marketplace/webhook-simulate",
    operation_id="admin_marketplace_webhook_simulate",
    response_model=MarketplaceWebhookOrderResponse,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_marketplace_webhook_simulate_endpoint(
    payload: MarketplaceWebhookOrderRequest,
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> MarketplaceWebhookOrderResponse:
    return await simulate_marketplace_webhook_order(pool, user=user, payload=payload)


@router.get(
    "/marketing/notifications",
    operation_id="admin_post_purchase_notifications_list",
    response_model=PostPurchaseNotificationListResponse,
    responses={403: {"model": ErrorEnvelope}, 503: {"model": ErrorEnvelope}},
)
async def admin_post_purchase_notifications_list_endpoint(
    _user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> PostPurchaseNotificationListResponse:
    return await list_post_purchase_notifications(pool, limit=limit)


@router.post(
    "/marketing/notifications/send",
    operation_id="admin_post_purchase_notification_send",
    response_model=PostPurchaseNotificationItem,
    status_code=201,
    responses={
        403: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def admin_post_purchase_notification_send_endpoint(
    payload: PostPurchaseNotificationSendRequest,
    user: Annotated[CurrentUser, Depends(_managers)],
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
) -> PostPurchaseNotificationItem:
    return await send_post_purchase_notification(pool, user=user, payload=payload)


webhook_router = APIRouter(prefix="/webhooks/marketplace", tags=["marketplace-webhooks"])


_marketplace_webhook_rate_limit = create_rate_limiter(
    key_prefix="marketplace_webhook", max_requests=60, window_seconds=60
)


@webhook_router.post(
    "/orders",
    dependencies=[Depends(_marketplace_webhook_rate_limit)],
    operation_id="marketplace_webhook_order_ingest",
    response_model=MarketplaceWebhookOrderResponse,
    responses={
        401: {"model": ErrorEnvelope},
        404: {"model": ErrorEnvelope},
        409: {"model": ErrorEnvelope},
        422: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def marketplace_webhook_order_ingest_endpoint(
    request: Request,
    pool: Annotated[asyncpg.Pool, Depends(get_db_pool)],
    x_marketplace_signature: Annotated[str | None, Header(alias="X-Marketplace-Signature")] = None,
) -> MarketplaceWebhookOrderResponse:
    raw_body = await request.body()
    if not verify_marketplace_webhook_signature(raw_body, x_marketplace_signature):
        raise_api_error(
            401,
            ErrorCode.UNAUTHORIZED,
            "Chữ ký webhook X-Marketplace-Signature không hợp lệ hoặc bị thiếu.",
        )
    try:
        payload = MarketplaceWebhookOrderRequest.model_validate_json(raw_body)
    except ValidationError as exc:
        raise_api_error(
            422,
            ErrorCode.VALIDATION_ERROR,
            f"Payload webhook đơn sàn không hợp lệ: {exc.errors()[0].get('msg', 'invalid json')}",
        )
    return await process_marketplace_webhook_order(
        pool,
        payload=payload,
        actor_id=None,
        hmac_verified=True,
    )
