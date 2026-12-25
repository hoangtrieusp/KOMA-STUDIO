"""Business logic for the inventory module: balances, transfers, adjustments."""

import secrets
from datetime import UTC, datetime
from typing import NoReturn
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.deps import CurrentUser, enforce_branch_scope, raise_api_error
from app.modules.inventory import repo
from app.modules.inventory.schemas import (
    AdjustmentRequest,
    AdjustmentResponse,
    BalanceListResponse,
    BalanceOut,
    ModulePingResponse,
    StockStatusFilter,
    TransferCreateRequest,
    TransferDispatchRequest,
    TransferItemOut,
    TransferListResponse,
    TransferOut,
    TransferReceiveRequest,
    WarehouseListResponse,
    WarehouseOut,
)

_CONFLICT = ErrorCode.CONFLICT

# RAISE EXCEPTION message prefixes of migration 013 -> (http status, kind, message)
_NOT_FOUND = ("TRANSFER_NOT_FOUND", "TRANSFER_ITEM_NOT_FOUND", "WAREHOUSE_NOT_FOUND")
_CONFLICTS = (
    "TRANSFER_INVALID_STATUS",
    "INSUFFICIENT_STOCK",
    "INSUFFICIENT_QUARANTINE_STOCK",
    "INVENTORY_NOT_FOUND",
    "IN_TRANSIT_STOCK_MISMATCH",
)
_INVALID = (
    "TRANSFER_REQUIRES_PHYSICAL_WAREHOUSES",
    "TRANSFER_HAS_NO_ITEMS",
    "INVALID_ITEMS_PAYLOAD",
    "INVALID_SHIP_QTY",
    "INVALID_RECEIVE_QTY",
    "INVALID_DELTA_QTY",
    "INVALID_REASON_CODE",
    "SHRINKAGE_REQUIRES_NEGATIVE_DELTA",
    "FOUND_STOCK_REQUIRES_POSITIVE_DELTA",
    "DAMAGE_QUARANTINE_REQUIRES_NEGATIVE_DELTA",
    "QUARANTINE_RELEASE_REQUIRES_POSITIVE_DELTA",
    "QUARANTINE_WRITE_OFF_REQUIRES",
    "QUARANTINE_ROUTING_REQUIRES_PHYSICAL_WAREHOUSE",
    "CANNOT_ADJUST_IN_TRANSIT_DIRECTLY",
)
_MISCONFIGURED = ("IN_TRANSIT_WAREHOUSE_MISSING", "QUARANTINE_WAREHOUSE_MISSING")


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


def _raise_rpc_error(exc: asyncpg.PostgresError) -> NoReturn:
    """Map migration-013 RPC errors to ErrorEnvelope. Unknown errors are re-raised (500)."""
    msg = getattr(exc, "message", None) or str(exc)
    if msg.startswith(_NOT_FOUND):
        raise_api_error(404, ErrorCode.NOT_FOUND, "Transfer, item or warehouse not found")
    if msg.startswith(_CONFLICTS):
        detail = msg.split(":", 1)[0]
        raise_api_error(409, _CONFLICT, f"Stock operation rejected: {detail}")
    if msg.startswith(_INVALID):
        raise_api_error(
            422, ErrorCode.VALIDATION_ERROR, f"Invalid stock operation: {msg.split(':', 1)[0]}"
        )
    if msg.startswith(_MISCONFIGURED):
        raise_api_error(503, ErrorCode.SERVICE_UNAVAILABLE, "Warehouse configuration incomplete")
    raise exc


def _namespaced_key(user: CurrentUser, key: str | None) -> str | None:
    """Idempotency keys are unique table-wide; namespace per user so keys never collide."""
    return f"{user.user_id}:{key.strip()}" if key and key.strip() else None


def _transfer_code() -> str:
    return f"TRF-{datetime.now(UTC):%y%m%d}-{secrets.token_hex(3).upper()}"


# ---------------------------------------------------------------- balances
async def list_warehouses(pool: asyncpg.Pool) -> WarehouseListResponse:
    async with pool.acquire() as conn:
        rows = await repo.list_physical_warehouses(conn)
    return WarehouseListResponse(
        items=[
            WarehouseOut(
                id=r["id"],
                code=r["code"],
                name=r["name"],
                is_hub=bool(r["is_hub"]),
            )
            for r in rows
        ]
    )


async def list_balances(
    pool: asyncpg.Pool,
    user: CurrentUser,
    *,
    warehouse_id: UUID | None,
    variant_id: UUID | None,
    q: str | None = None,
    stock_status: StockStatusFilter | None = None,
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
            q=q,
            stock_status=stock_status,
            limit=page_size,
            offset=(page - 1) * page_size,
        )
    return BalanceListResponse(
        items=[
            BalanceOut(
                variant_id=r["variant_id"],
                warehouse_id=r["warehouse_id"],
                warehouse_code=r["warehouse_code"],
                warehouse_name=r.get("warehouse_name"),
                sku=r["sku"],
                product_name=r.get("product_name"),
                color=r.get("color"),
                size=r.get("size"),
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


async def list_transfers(
    pool: asyncpg.Pool,
    user: CurrentUser,
    *,
    status: str | None,
    page: int,
    page_size: int,
) -> TransferListResponse:
    branch_filter: UUID | None = None
    if user.role != UserRole.SUPER_ADMIN:
        if user.branch_id is None:
            raise_api_error(
                403, ErrorCode.FORBIDDEN_BRANCH_SCOPE, "Access restricted to assigned store branch"
            )
        branch_filter = user.branch_id

    async with pool.acquire() as conn:
        rows = await repo.list_transfers(
            conn,
            branch_id=branch_filter,
            status=status,
            limit=page_size,
            offset=(page - 1) * page_size,
        )
        transfer_ids = [r["id"] for r in rows]
        item_rows = await repo.get_transfers_items_batch(conn, transfer_ids)

    items_by_transfer: dict[UUID, list[TransferItemOut]] = {}
    for i in item_rows:
        items_by_transfer.setdefault(i["transfer_id"], []).append(
            TransferItemOut(
                variant_id=i["variant_id"],
                sku=i["sku"],
                qty_requested=int(i["qty_requested"]),
                qty_shipped=int(i["qty_shipped"] or 0),
                qty_received=int(i["qty_received"] or 0),
                qty_damaged=int(i["qty_damaged"] or 0),
            )
        )

    return TransferListResponse(
        items=[
            TransferOut(
                id=r["id"],
                transfer_code=r["transfer_code"],
                status=r["status"],
                from_warehouse_id=r["from_warehouse_id"],
                from_warehouse_code=r["from_warehouse_code"],
                to_warehouse_id=r["to_warehouse_id"],
                to_warehouse_code=r["to_warehouse_code"],
                note=r["note"] or "",
                created_at=r["created_at"],
                shipped_at=r["shipped_at"],
                received_at=r["received_at"],
                items=items_by_transfer.get(r["id"], []),
            )
            for r in rows
        ],
        total=int(rows[0]["total"]) if rows else 0,
        page=page,
        page_size=page_size,
    )


# --------------------------------------------------------------- transfers
async def _load_transfer(conn: asyncpg.Connection, transfer_id: UUID) -> TransferOut:
    t = await repo.get_transfer(conn, transfer_id)
    if t is None:
        raise_api_error(404, ErrorCode.NOT_FOUND, "Transfer not found")
    items = await repo.get_transfer_items(conn, transfer_id)
    return TransferOut(
        id=t["id"],
        transfer_code=t["transfer_code"],
        status=t["status"],
        from_warehouse_id=t["from_warehouse_id"],
        from_warehouse_code=t["from_warehouse_code"],
        to_warehouse_id=t["to_warehouse_id"],
        to_warehouse_code=t["to_warehouse_code"],
        note=t["note"] or "",
        created_at=t["created_at"],
        shipped_at=t["shipped_at"],
        received_at=t["received_at"],
        items=[
            TransferItemOut(
                variant_id=i["variant_id"],
                sku=i["sku"],
                qty_requested=int(i["qty_requested"]),
                qty_shipped=int(i["qty_shipped"] or 0),
                qty_received=int(i["qty_received"] or 0),
                qty_damaged=int(i["qty_damaged"] or 0),
            )
            for i in items
        ],
    )


async def create_transfer(
    pool: asyncpg.Pool,
    user: CurrentUser,
    body: TransferCreateRequest,
    *,
    idempotency_key: str | None,
) -> TransferOut:
    if body.from_warehouse_id == body.to_warehouse_id:
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Source and destination must differ")
    # Only the source branch (or SUPER_ADMIN) may create an outbound transfer.
    enforce_branch_scope(user, body.from_warehouse_id)
    key = _namespaced_key(user, idempotency_key)

    async with pool.acquire() as conn, conn.transaction():
        if key:
            existing = await repo.find_transfer_by_key(conn, key)
            if existing is not None:
                same = (
                    existing["from_warehouse_id"] == body.from_warehouse_id
                    and existing["to_warehouse_id"] == body.to_warehouse_id
                )
                if not same:
                    raise_api_error(
                        409, _CONFLICT, "Idempotency-Key reused with a different request"
                    )
                return await _load_transfer(conn, existing["id"])

        whs = await repo.get_warehouses(conn, [body.from_warehouse_id, body.to_warehouse_id])
        if len(whs) != 2 or any(w["is_virtual"] for w in whs):
            raise_api_error(
                422, ErrorCode.VALIDATION_ERROR, "Both warehouses must exist and be physical"
            )
        variant_ids = [i.variant_id for i in body.items]
        if await repo.count_existing_variants(conn, variant_ids) != len(variant_ids):
            raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Unknown variant in items")

        try:
            transfer_id = await repo.insert_transfer(
                conn,
                transfer_code=_transfer_code(),
                from_warehouse_id=body.from_warehouse_id,
                to_warehouse_id=body.to_warehouse_id,
                created_by=user.user_id,
                note=body.note.strip(),
                idempotency_key=key,
            )
        except asyncpg.UniqueViolationError:
            raise_api_error(409, _CONFLICT, "Duplicate request; please retry")
        await repo.insert_transfer_items(
            conn, transfer_id, [(i.variant_id, i.qty) for i in body.items]
        )
        return await _load_transfer(conn, transfer_id)


async def get_transfer(pool: asyncpg.Pool, user: CurrentUser, transfer_id: UUID) -> TransferOut:
    async with pool.acquire() as conn:
        transfer = await _load_transfer(conn, transfer_id)
    _enforce_either_end(user, transfer)
    return transfer


def _enforce_either_end(user: CurrentUser, transfer: TransferOut) -> None:
    """A branch may see a transfer if it is the source or the destination."""
    if user.role == UserRole.SUPER_ADMIN:
        return
    if user.branch_id not in (transfer.from_warehouse_id, transfer.to_warehouse_id):
        enforce_branch_scope(user, transfer.from_warehouse_id)  # raises FORBIDDEN_BRANCH_SCOPE


async def dispatch_transfer(
    pool: asyncpg.Pool, user: CurrentUser, transfer_id: UUID, body: TransferDispatchRequest
) -> TransferOut:
    async with pool.acquire() as conn:
        current = await _load_transfer(conn, transfer_id)
        enforce_branch_scope(user, current.from_warehouse_id)  # only the sender ships
        items = (
            [{"variant_id": str(i.variant_id), "qty_shipped": i.qty_shipped} for i in body.items]
            if body.items is not None
            else None
        )
        try:
            await repo.dispatch_transfer(conn, transfer_id, user.user_id, items)
        except asyncpg.PostgresError as exc:
            _raise_rpc_error(exc)
        return await _load_transfer(conn, transfer_id)


async def receive_transfer(
    pool: asyncpg.Pool, user: CurrentUser, transfer_id: UUID, body: TransferReceiveRequest
) -> TransferOut:
    async with pool.acquire() as conn:
        current = await _load_transfer(conn, transfer_id)
        enforce_branch_scope(user, current.to_warehouse_id)  # only the receiver confirms
        items = (
            [
                {
                    "variant_id": str(i.variant_id),
                    "qty_received": i.qty_received,
                    "qty_damaged": i.qty_damaged,
                    "note": i.note.strip(),
                }
                for i in body.items
            ]
            if body.items is not None
            else None
        )
        try:
            await repo.receive_transfer(conn, transfer_id, user.user_id, items, body.note.strip())
        except asyncpg.PostgresError as exc:
            _raise_rpc_error(exc)
        return await _load_transfer(conn, transfer_id)


# ------------------------------------------------------------- adjustments
async def adjust_stock(
    pool: asyncpg.Pool,
    user: CurrentUser,
    body: AdjustmentRequest,
    *,
    idempotency_key: str | None,
) -> AdjustmentResponse:
    # Virtual *-QUARANTINE warehouses never equal a user's branch_id, so only SUPER_ADMIN
    # can write off quarantine stock (intentional: sensitive operation).
    enforce_branch_scope(user, body.warehouse_id)
    async with pool.acquire() as conn:
        try:
            result = await repo.adjust_inventory(
                conn,
                warehouse_id=body.warehouse_id,
                variant_id=body.variant_id,
                delta_qty=body.delta_qty,
                reason_code=body.reason_code,
                actor_id=user.user_id,
                note=body.note.strip(),
                idempotency_key=_namespaced_key(user, idempotency_key),
            )
        except asyncpg.PostgresError as exc:
            _raise_rpc_error(exc)
    return AdjustmentResponse(
        adjustment_id=UUID(str(result["adjustment_id"])),
        idempotent_replay=bool(result["idempotent_replay"]),
        warehouse_id=UUID(str(result["warehouse_id"])),
        variant_id=UUID(str(result["variant_id"])),
        delta_qty=int(result["delta_qty"]),
        reason_code=str(result["reason_code"]),
        quarantine_warehouse_id=(
            UUID(str(result["quarantine_warehouse_id"]))
            if result.get("quarantine_warehouse_id")
            else None
        ),
        on_hand=result.get("on_hand"),
        available=result.get("available"),
    )
