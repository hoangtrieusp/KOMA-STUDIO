"""Business logic for the inventory module."""

from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.deps import CurrentUser, enforce_branch_scope, raise_api_error
from app.modules.inventory import repo
from app.modules.inventory.schemas import BalanceListResponse, BalanceOut, ModulePingResponse


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


async def list_balances(
    pool: asyncpg.Pool,
    user: CurrentUser,
    *,
    warehouse_id: UUID | None,
    variant_id: UUID | None,
    page: int,
    page_size: int,
) -> BalanceListResponse:
    # SUPER_ADMIN may read every warehouse; staff are locked to their own branch.
    target = warehouse_id
    if user.role != UserRole.SUPER_ADMIN:
        target = warehouse_id or user.branch_id
        if target is None:
            raise_api_error(
                403, ErrorCode.FORBIDDEN_BRANCH_SCOPE, "Access restricted to assigned store branch"
            )
    if target is not None:
        enforce_branch_scope(user, target)

    async with pool.acquire() as conn:
        rows = await repo.list_balances(
            conn,
            warehouse_id=target,
            variant_id=variant_id,
            limit=page_size,
            offset=(page - 1) * page_size,
        )
    return BalanceListResponse(
        items=[
            BalanceOut(
                variant_id=r["variant_id"],
                warehouse_id=r["warehouse_id"],
                warehouse_code=r["warehouse_code"],
                sku=r["sku"],
                on_hand=int(r["on_hand"]),
                reserved=int(r["reserved"]),
                available=int(r["available"]),
            )
            for r in rows
        ],
        total=int(rows[0]["total"]) if rows else 0,
        page=page,
        page_size=page_size,
    )