from typing import Annotated, Any
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query, Response
from koma_contracts import ErrorEnvelope

from app.core.deps import CurrentUser, get_client_ip_hmac, get_current_user, get_db_pool
from app.core.rate_limit import create_rate_limiter
from app.modules.orders import service
from app.modules.orders.schemas import (
    CancelOrderRequest,
    CartResponse,
    CartUpsertRequest,
    CheckoutRequest,
    CheckoutResponse,
    ModulePingResponse,
    OrderDetail,
    OrderListResponse,
    PublicVoucherListResponse,
    ReceiptVerifyResponse,
    ReturnOrderRequest,
    ReturnOrderResponse,
    VoucherValidateRequest,
    VoucherValidateResponse,
)

router = APIRouter(prefix="/orders", tags=["orders"])

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]

_ERR: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorEnvelope},
    404: {"model": ErrorEnvelope},
    409: {"model": ErrorEnvelope},
    422: {"model": ErrorEnvelope},
    429: {"model": ErrorEnvelope},
    503: {"model": ErrorEnvelope},
}

_checkout_rate_limit = create_rate_limiter(
    key_prefix="orders_checkout", max_requests=10, window_seconds=60
)
_cart_rate_limit = create_rate_limiter(key_prefix="orders_cart", max_requests=60, window_seconds=60)
_orders_read_rate_limit = create_rate_limiter(
    key_prefix="orders_read", max_requests=60, window_seconds=60
)
_orders_action_rate_limit = create_rate_limiter(
    key_prefix="orders_action", max_requests=20, window_seconds=60
)


@router.get(
    "/ping",
    operation_id="orders_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return service.get_ping_payload("orders")


@router.get(
    "/cart",
    operation_id="orders_get_cart",
    response_model=CartResponse,
    dependencies=[Depends(_cart_rate_limit)],
    responses=_ERR,
)
async def get_cart(
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    voucher_code: Annotated[str | None, Query(max_length=32)] = None,
) -> CartResponse:
    return await service.get_cart(pool, user, voucher_code=voucher_code)


@router.put(
    "/cart/items",
    operation_id="orders_put_cart_items",
    response_model=CartResponse,
    dependencies=[Depends(_cart_rate_limit)],
    responses=_ERR,
)
async def put_cart_items(
    body: CartUpsertRequest,
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> CartResponse:
    return await service.replace_cart_items(pool, user, body)


@router.get(
    "/vouchers/public",
    operation_id="orders_list_public_vouchers",
    response_model=PublicVoucherListResponse,
    dependencies=[Depends(_cart_rate_limit)],
    responses=_ERR,
)
async def list_public_vouchers(
    pool: Pool,
) -> PublicVoucherListResponse:
    return await service.list_public_vouchers(pool)


@router.post(
    "/vouchers/validate",
    operation_id="orders_validate_voucher",
    response_model=VoucherValidateResponse,
    dependencies=[Depends(_cart_rate_limit)],
    responses=_ERR,
)
async def validate_voucher(
    body: VoucherValidateRequest,
    pool: Pool,
) -> VoucherValidateResponse:
    return await service.validate_voucher(pool, body)


@router.post(
    "/checkout",
    operation_id="orders_checkout",
    response_model=CheckoutResponse,
    status_code=201,
    dependencies=[Depends(_checkout_rate_limit)],
    responses=_ERR,
)
async def checkout(
    body: CheckoutRequest,
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    ip_hmac: Annotated[str, Depends(get_client_ip_hmac)],
) -> CheckoutResponse:
    return await service.checkout(pool, user, body, ip_hmac=ip_hmac)


@router.get("", operation_id="orders_list", response_model=OrderListResponse, responses=_ERR)
async def list_orders(
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> OrderListResponse:
    return await service.list_orders(pool, user, page=page, page_size=page_size)


@router.get(
    "/public/verify-receipt",
    operation_id="orders_public_verify_receipt",
    response_model=ReceiptVerifyResponse,
    dependencies=[Depends(_cart_rate_limit)],
    responses=_ERR,
)
async def public_verify_receipt(
    pool: Pool,
    order_code: Annotated[str, Query(min_length=4, max_length=64)],
) -> ReceiptVerifyResponse:
    return await service.verify_receipt_public(pool, order_code)


@router.get(
    "/{order_id}",
    operation_id="orders_get",
    response_model=OrderDetail,
    dependencies=[Depends(_orders_read_rate_limit)],
    responses=_ERR,
)
async def get_order(
    order_id: UUID,
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> OrderDetail:
    return await service.get_order(pool, user, order_id)


@router.get(
    "/{order_id}/receipt-verify",
    operation_id="orders_receipt_verify",
    response_model=ReceiptVerifyResponse,
    dependencies=[Depends(_orders_read_rate_limit)],
    responses=_ERR,
)
async def receipt_verify(
    order_id: UUID,
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> ReceiptVerifyResponse:
    return await service.verify_receipt(pool, user, order_id)


@router.get(
    "/{order_id}/receipt.pdf",
    operation_id="orders_receipt_pdf",
    response_class=Response,
    dependencies=[Depends(_orders_read_rate_limit)],
    responses={200: {"content": {"application/pdf": {}}}, 403: {"model": ErrorEnvelope}, **_ERR},
)
async def receipt_pdf(
    order_id: UUID,
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> Response:
    order_code, pdf = await service.receipt_pdf(pool, user, order_id)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{order_code}.pdf"'},
    )


@router.post(
    "/{order_id}/cancel",
    operation_id="orders_cancel",
    response_model=OrderDetail,
    dependencies=[Depends(_orders_action_rate_limit)],
    responses=_ERR,
)
async def cancel_order(
    order_id: UUID,
    body: CancelOrderRequest,
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> OrderDetail:
    return await service.cancel_order(pool, user, order_id, body)


@router.post(
    "/{order_id}/return",
    operation_id="orders_request_return",
    response_model=ReturnOrderResponse,
    status_code=201,
    dependencies=[Depends(_orders_action_rate_limit)],
    responses=_ERR,
)
async def request_return(
    order_id: UUID,
    body: ReturnOrderRequest,
    pool: Pool,
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> ReturnOrderResponse:
    return await service.request_return(pool, user, order_id, body)
