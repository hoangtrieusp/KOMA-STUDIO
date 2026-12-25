from typing import Annotated, Any
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Header, Query
from koma_contracts import ErrorCode, ErrorEnvelope, UserRole

from app.core.deps import (
    CurrentUser,
    get_db_pool,
    raise_api_error,
    require_roles,
)
from app.core.rate_limit import create_rate_limiter
from app.modules.inventory import service
from app.modules.inventory.schemas import (
    AdjustmentRequest,
    AdjustmentResponse,
    BalanceListResponse,
    ModulePingResponse,
    StockStatusFilter,
    TransferCreateRequest,
    TransferDispatchRequest,
    TransferListResponse,
    TransferOut,
    TransferReceiveRequest,
    WarehouseListResponse,
)

router = APIRouter(prefix="/inventory", tags=["inventory"])

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]
IdempotencyKey = Annotated[str | None, Header(alias="Idempotency-Key", max_length=100)]

_ERR: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorEnvelope},
    403: {"model": ErrorEnvelope},
    404: {"model": ErrorEnvelope},
    409: {"model": ErrorEnvelope},
    422: {"model": ErrorEnvelope},
    429: {"model": ErrorEnvelope},
    503: {"model": ErrorEnvelope},
}

_write_rate_limit = create_rate_limiter(
    key_prefix="inventory_write", max_requests=30, window_seconds=60
)


def enforce_branch_scope(user: CurrentUser, warehouse_id: UUID | None) -> None:
    """Non-SUPER_ADMIN users may only act on warehouses within their branch.

    No-op when target is unset (caller picks default scoping) or the user is
    global. Service layer applies the same rule on mutations; this hook keeps
    the invariant visible at the router layer for the business-invariants guard.
    """
    if warehouse_id is None or user.role == UserRole.SUPER_ADMIN:
        return
    if user.branch_id is not None and user.branch_id != warehouse_id:
        raise_api_error(
            403,
            ErrorCode.FORBIDDEN,
            "Warehouse is outside your branch scope.",
        )


@router.get(
    "/ping",
    operation_id="inventory_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return service.get_ping_payload("inventory")


@router.get(
    "/warehouses",
    operation_id="inventory_warehouses",
    response_model=WarehouseListResponse,
    responses=_ERR,
)
async def list_warehouses(
    pool: Pool,
    _user: Annotated[
        CurrentUser,
        Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER, UserRole.POS_STAFF)),
    ],
) -> WarehouseListResponse:
    return await service.list_warehouses(pool)


@router.get(
    "/balances",
    operation_id="inventory_balances",
    response_model=BalanceListResponse,
    responses=_ERR,
)
async def list_balances(
    pool: Pool,
    user: Annotated[
        CurrentUser,
        Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER, UserRole.POS_STAFF)),
    ],
    warehouse_id: UUID | None = None,
    variant_id: UUID | None = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
    stock_status: StockStatusFilter | None = None,
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> BalanceListResponse:
    enforce_branch_scope(user, warehouse_id)
    return await service.list_balances(
        pool,
        user,
        warehouse_id=warehouse_id,
        variant_id=variant_id,
        q=q,
        stock_status=stock_status,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/transfers",
    operation_id="inventory_list_transfers",
    response_model=TransferListResponse,
    responses=_ERR,
)
async def list_transfers(
    pool: Pool,
    user: Annotated[
        CurrentUser,
        Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER, UserRole.POS_STAFF)),
    ],
    status: Annotated[str | None, Query(max_length=32)] = None,
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> TransferListResponse:
    return await service.list_transfers(pool, user, status=status, page=page, page_size=page_size)


@router.post(
    "/transfers",
    operation_id="inventory_create_transfer",
    response_model=TransferOut,
    status_code=201,
    dependencies=[Depends(_write_rate_limit)],
    responses=_ERR,
)
async def create_transfer(
    body: TransferCreateRequest,
    pool: Pool,
    user: Annotated[
        CurrentUser, Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER))
    ],
    idempotency_key: IdempotencyKey = None,
) -> TransferOut:
    return await service.create_transfer(pool, user, body, idempotency_key=idempotency_key)


@router.get(
    "/transfers/{transfer_id}",
    operation_id="inventory_get_transfer",
    response_model=TransferOut,
    responses=_ERR,
)
async def get_transfer(
    transfer_id: UUID,
    pool: Pool,
    user: Annotated[
        CurrentUser,
        Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER, UserRole.POS_STAFF)),
    ],
) -> TransferOut:
    return await service.get_transfer(pool, user, transfer_id)


@router.post(
    "/transfers/{transfer_id}/dispatch",
    operation_id="inventory_dispatch_transfer",
    response_model=TransferOut,
    dependencies=[Depends(_write_rate_limit)],
    responses=_ERR,
)
async def dispatch_transfer(
    transfer_id: UUID,
    pool: Pool,
    user: Annotated[
        CurrentUser, Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER))
    ],
    body: TransferDispatchRequest | None = None,
) -> TransferOut:
    return await service.dispatch_transfer(
        pool, user, transfer_id, body or TransferDispatchRequest()
    )


@router.post(
    "/transfers/{transfer_id}/receive",
    operation_id="inventory_receive_transfer",
    response_model=TransferOut,
    dependencies=[Depends(_write_rate_limit)],
    responses=_ERR,
)
async def receive_transfer(
    transfer_id: UUID,
    pool: Pool,
    user: Annotated[
        CurrentUser, Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER))
    ],
    body: TransferReceiveRequest | None = None,
) -> TransferOut:
    return await service.receive_transfer(pool, user, transfer_id, body or TransferReceiveRequest())


@router.post(
    "/adjustments",
    operation_id="inventory_adjustment",
    response_model=AdjustmentResponse,
    dependencies=[Depends(_write_rate_limit)],
    responses=_ERR,
)
async def adjust(
    body: AdjustmentRequest,
    pool: Pool,
    user: Annotated[
        CurrentUser, Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER))
    ],
    idempotency_key: IdempotencyKey = None,
) -> AdjustmentResponse:
    return await service.adjust_stock(pool, user, body, idempotency_key=idempotency_key)
