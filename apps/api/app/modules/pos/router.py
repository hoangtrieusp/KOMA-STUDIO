from datetime import date
from typing import Annotated, Any
from uuid import UUID

import asyncpg
from app.core.deps import (
    CurrentUser,
    enforce_branch_scope,
    get_client_ip_hmac,
    get_db_pool,
    require_roles,
)
from app.core.rate_limit import create_rate_limiter
from app.modules.pos import service
from app.modules.pos.schemas import (
    ModulePingResponse,
    PosExchangeRequest,
    PosExchangeResponse,
    PosOrderRequest,
    PosOrderResponse,
    PosProductListResponse,
    PosScanResponse,
    ShiftSummaryResponse,
)
from fastapi import APIRouter, Depends, Query
from koma_contracts import ErrorEnvelope, UserRole

router = APIRouter(prefix="/pos", tags=["pos"])

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]
Staff = Annotated[
    CurrentUser,
    Depends(require_roles(UserRole.POS_STAFF, UserRole.STORE_MANAGER, UserRole.SUPER_ADMIN)),
]

_ERR: dict[int | str, dict[str, Any]] = {
    code: {"model": ErrorEnvelope} for code in (401, 403, 404, 409, 422, 429, 503)
}

# Keyed by /24 subnet, so every till in one shop shares these buckets.
_scan_limit = create_rate_limiter(key_prefix="pos_scan", max_requests=300, window_seconds=60)
_write_limit = create_rate_limiter(key_prefix="pos_write", max_requests=120, window_seconds=60)


@router.get(
    "/ping",
    operation_id="pos_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return service.get_ping_payload("pos")


@router.get(
    "/products",
    operation_id="pos_list_products",
    response_model=PosProductListResponse,
    dependencies=[Depends(_scan_limit)],
    responses=_ERR,
)
async def list_products(
    pool: Pool,
    user: Staff,
    q: Annotated[str | None, Query(max_length=100)] = None,
    warehouse_id: Annotated[UUID | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 12,
) -> PosProductListResponse:
    if warehouse_id is not None:
        enforce_branch_scope(user, warehouse_id)
    return await service.list_products(pool, user, q=q, warehouse_id=warehouse_id, limit=limit)


@router.get(
    "/scan/{barcode}",
    operation_id="pos_scan",
    response_model=PosScanResponse,
    dependencies=[Depends(_scan_limit)],
    responses=_ERR,
)
async def scan(
    barcode: str,
    pool: Pool,
    user: Staff,
    warehouse_id: Annotated[UUID | None, Query()] = None,
) -> PosScanResponse:
    if warehouse_id is not None:
        enforce_branch_scope(user, warehouse_id)
    return await service.scan(pool, user, barcode, warehouse_id)

@router.post(
    "/orders",
    operation_id="pos_create_order",
    response_model=PosOrderResponse,
    status_code=201,
    dependencies=[Depends(_write_limit)],
    responses=_ERR,
)
async def create_order(
    body: PosOrderRequest,
    pool: Pool,
    user: Staff,
    ip_hmac: Annotated[str, Depends(get_client_ip_hmac)],
) -> PosOrderResponse:
    return await service.create_order(pool, user, body, ip_hmac=ip_hmac)


@router.post(
    "/orders/{order_id}/exchange",
    operation_id="pos_exchange",
    response_model=PosExchangeResponse,
    dependencies=[Depends(_write_limit)],
    responses=_ERR,
)
async def exchange(
    order_id: UUID, body: PosExchangeRequest, pool: Pool, user: Staff
) -> PosExchangeResponse:
    return await service.exchange(pool, user, order_id, body)


_shift_summary_limit = create_rate_limiter(
    key_prefix="pos_shift_summary", max_requests=30, window_seconds=60
)


@router.get(
    "/shift-summary",
    dependencies=[Depends(_shift_summary_limit)],
    operation_id="pos_shift_summary",
    response_model=ShiftSummaryResponse,
    responses=_ERR,
)
async def shift_summary(
    pool: Pool,
    user: Staff,
    business_date: Annotated[date | None, Query(alias="date")] = None,
    warehouse_id: Annotated[UUID | None, Query()] = None,
) -> ShiftSummaryResponse:
    if warehouse_id is not None:
        enforce_branch_scope(user, warehouse_id)
    return await service.shift_summary(pool, user, business_date, warehouse_id)
