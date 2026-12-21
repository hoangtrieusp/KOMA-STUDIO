from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query
from koma_contracts import ErrorEnvelope, UserRole

from app.core.deps import CurrentUser, get_db_pool, require_roles
from app.modules.inventory import service
from app.modules.inventory.schemas import BalanceListResponse, ModulePingResponse

router = APIRouter(prefix="/inventory", tags=["inventory"])

Pool = Annotated[asyncpg.Pool, Depends(get_db_pool)]


@router.get(
    "/ping",
    operation_id="inventory_ping",
    response_model=ModulePingResponse,
    responses={503: {"model": ErrorEnvelope}},
)
async def ping() -> ModulePingResponse:
    return service.get_ping_payload("inventory")


@router.get(
    "/balances",
    operation_id="inventory_balances",
    response_model=BalanceListResponse,
    responses={
        401: {"model": ErrorEnvelope},
        403: {"model": ErrorEnvelope},
        503: {"model": ErrorEnvelope},
    },
)
async def list_balances(
    pool: Pool,
    user: Annotated[
        CurrentUser,
        Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.STORE_MANAGER, UserRole.POS_STAFF)),
    ],
    warehouse_id: UUID | None = None,
    variant_id: UUID | None = None,
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> BalanceListResponse:
    return await service.list_balances(
        pool, user, warehouse_id=warehouse_id, variant_id=variant_id, page=page, page_size=page_size
    )