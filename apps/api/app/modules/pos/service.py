"""Business logic service for pos module: scan, counter sale, return/exchange, shift."""

import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from typing import NoReturn
from uuid import NAMESPACE_URL, UUID, uuid5

import asyncpg
from app.core.deps import CurrentUser, enforce_branch_scope, raise_api_error
from app.modules.catalog import repo as catalog_repo
from app.modules.catalog.service import is_valid_ean13
from app.modules.orders import repo as orders_repo
from app.modules.orders import service as orders_service
from app.modules.payments import repo as payments_repo
from app.modules.payments import service as payments_service
from app.modules.pos import repo
from app.modules.pos.schemas import (
    ModulePingResponse,
    PosExchangeItemIn,
    PosExchangeRequest,
    PosExchangeResponse,
    PosOrderLine,
    PosOrderRequest,
    PosOrderResponse,
    PosProductListResponse,
    PosScanResponse,
    ShiftPayment,
    ShiftSummaryResponse,
)
from koma_contracts import ErrorCode, UserRole

VN_TZ = timezone(timedelta(hours=7))  # Vietnam has no DST
_RETURNABLE_STATUS = ("COMPLETED", "DELIVERED")
_RETURNABLE_PAYMENT = ("PAID", "PARTIALLY_REFUNDED")

ItemKey = tuple[UUID, int, str, UUID | None]


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


# ------------------------------------------------------------- pure helpers
def resolve_branch(user: CurrentUser, requested: UUID | None) -> UUID:
    """Staff are pinned to their own branch; only SUPER_ADMIN may pick one."""
    if user.role == UserRole.SUPER_ADMIN:
        branch = requested or user.branch_id
        if branch is None:
            raise_api_error(422, ErrorCode.VALIDATION_ERROR, "warehouse_id is required")
        return branch
    if user.branch_id is None:
        raise_api_error(403, ErrorCode.FORBIDDEN_BRANCH_SCOPE, "No branch assigned")
    if requested is not None:
        enforce_branch_scope(user, requested)
    return user.branch_id


def pos_order_code(cashier_id: UUID, idempotency_key: str) -> str:
    """Deterministic, so orders.order_code UNIQUE doubles as the idempotency guard."""
    digest = hashlib.sha256(f"{cashier_id}|{idempotency_key}".encode()).hexdigest()
    return f"POS-{digest[:24].upper()}"


def merge_items(pairs: list[tuple[UUID, int]]) -> dict[UUID, int]:
    merged: dict[UUID, int] = {}
    for variant_id, qty in pairs:
        merged[variant_id] = merged.get(variant_id, 0) + qty
    return merged


def line_credit(net_vnd: int, bought: int, returned_before: int, qty: int) -> int:
    """Value of `qty` more units; the rounding remainder lands on the last unit."""
    if qty <= 0 or returned_before + qty > bought:
        raise ValueError("returned quantity exceeds purchased quantity")
    return net_vnd * (returned_before + qty) // bought - net_vnd * returned_before // bought


def settle(credit_vnd: int, new_goods_vnd: int) -> tuple[int, int]:
    """Return (refund_vnd, surcharge_vnd); at most one is non-zero."""
    return max(0, credit_vnd - new_goods_vnd), max(0, new_goods_vnd - credit_vnd)


def replacement_value(new_price: int, old_price: int, qty: int, credit_vnd: int) -> int:
    """Same shelf price (size/colour swap, faulty item) is an even swap, voucher or not."""
    return credit_vnd if new_price == old_price else new_price * qty


def vn_day_range(day: date) -> tuple[datetime, datetime]:
    start = datetime(day.year, day.month, day.day, tzinfo=VN_TZ)
    return start, start + timedelta(days=1)


def _request_keys(items: list[PosExchangeItemIn]) -> set[ItemKey]:
    return {(i.order_item_id, i.qty, i.condition, i.exchange_variant_id) for i in items}


def _raise_rpc(exc: asyncpg.PostgresError) -> NoReturn:
    msg = getattr(exc, "message", None) or str(exc)
    if msg.startswith(("INSUFFICIENT_STOCK", "INVENTORY_NOT_FOUND")):
        raise_api_error(409, ErrorCode.INSUFFICIENT_STOCK, "Insufficient stock at this branch")
    if msg.startswith("VOUCHER_"):
        raise_api_error(422, ErrorCode.VOUCHER_INVALID, f"Voucher rejected: {msg.split(':')[0]}")
    raise exc


def _stock_json(items: dict[UUID, int], warehouse_id: UUID) -> str:
    return json.dumps(
        [
            {"variant_id": str(v), "warehouse_id": str(warehouse_id), "qty": q}
            for v, q in items.items()
        ]
    )


# ------------------------------------------------------------- scan & quick catalog
async def list_products(
    pool: asyncpg.Pool,
    user: CurrentUser,
    *,
    q: str | None = None,
    warehouse_id: UUID | None = None,
    limit: int = 12,
) -> PosProductListResponse:
    async with pool.acquire() as conn:
        if user.role == UserRole.SUPER_ADMIN and warehouse_id is None and user.branch_id is None:
            wh = await repo.get_default_retail_warehouse(conn)
            if wh is None:
                raise_api_error(404, ErrorCode.NOT_FOUND, "No retail warehouse found")
            branch_id = wh["id"]
            branch_code = str(wh["code"])
        else:
            branch_id = resolve_branch(user, warehouse_id)
            wh = await repo.get_warehouse_info(conn, branch_id)
            branch_code = str(wh["code"]) if wh is not None else "BRANCH"

        rows = await repo.search_branch_products(conn, branch_id, q=q, limit=limit)

    return PosProductListResponse(
        warehouse_id=branch_id,
        warehouse_code=branch_code,
        items=[
            PosScanResponse(
                id=row["id"],
                sku=row["sku"],
                ean13=row["ean13"],
                color=row["color"],
                size=row["size"],
                list_price_vnd=int(row["list_price"]),
                sale_price_vnd=int(row["sale_price"]),
                product_id=row["product_id"],
                product_slug=row["product_slug"],
                product_name=row["product_name"],
                image_key=row["image_key"],
                warehouse_id=branch_id,
                available_qty=int(row["available_qty"]),
            )
            for row in rows
        ],
    )


async def scan(
    pool: asyncpg.Pool, user: CurrentUser, barcode: str, warehouse_id: UUID | None
) -> PosScanResponse:
    if not barcode.startswith("893") or not is_valid_ean13(barcode):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Invalid EAN-13 barcode (prefix 893)")
    branch = resolve_branch(user, warehouse_id)
    async with pool.acquire() as conn:
        row = await catalog_repo.get_variant_by_ean(conn, barcode)
        if row is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Variant not found")
        available = await repo.available_qty(conn, row["id"], branch)
    return PosScanResponse(
        id=row["id"],
        sku=row["sku"],
        ean13=row["ean13"],
        color=row["color"],
        size=row["size"],
        list_price_vnd=int(row["list_price"]),
        sale_price_vnd=int(row["sale_price"]),
        product_id=row["product_id"],
        product_slug=row["product_slug"],
        product_name=row["product_name"],
        image_key=row["image_key"],
        warehouse_id=branch,
        available_qty=available,
    )


# ------------------------------------------------------------- counter sale
async def _order_response(
    conn: asyncpg.Connection, order: asyncpg.Record, *, replayed: bool
) -> PosOrderResponse:
    lines = await repo.get_order_lines(conn, order["id"])
    return PosOrderResponse(
        order_id=order["id"],
        order_code=order["order_code"],
        warehouse_id=order["warehouse_id"],
        status=order["status"],
        payment_status=order["payment_status"],
        payment_method=order["provider"],
        subtotal_vnd=int(order["subtotal_vnd"]),
        discount_vnd=int(order["discount_amount"]),
        total_vnd=int(order["total_vnd"]),
        paid_at=order["paid_at"],
        receipt_signature=order["receipt_signature"],
        receipt_pdf_path=f"/api/v1/orders/{order['id']}/receipt.pdf",
        customer_phone=(
            order["shipping_recipient"] if "shipping_recipient" in order else None
        ),
        items=[
            PosOrderLine(
                order_item_id=ln["id"],
                variant_id=ln["variant_id"],
                sku=ln["sku"],
                product_name=ln["product_name"],
                qty=int(ln["qty"]),
                unit_price_vnd=int(ln["unit_price"]),
                discount_vnd=int(ln["voucher_discount_allocated"]),
            )
            for ln in lines
        ],
        replayed=replayed,
    )


async def create_order(
    pool: asyncpg.Pool, user: CurrentUser, body: PosOrderRequest, *, ip_hmac: str
) -> PosOrderResponse:
    branch = resolve_branch(user, body.warehouse_id)
    enforce_branch_scope(user, branch)
    wanted = merge_items([(i.variant_id, i.qty) for i in body.items])
    voucher_code = (body.voucher_code or "").strip().upper() or None
    code = pos_order_code(user.user_id, body.idempotency_key)

    async with pool.acquire() as conn, conn.transaction():
        await repo.lock_key(conn, code)
        old = await repo.get_order_by_code(conn, code)
        if old is not None:
            lines = await repo.get_order_lines(conn, old["id"])
            same = (
                old["warehouse_id"] == branch
                and old["provider"] == body.payment_method
                and old["voucher_code"] == voucher_code
                and merge_items([(ln["variant_id"], int(ln["qty"])) for ln in lines]) == wanted
            )
            if not same:
                raise_api_error(
                    409, ErrorCode.IDEMPOTENCY_CONFLICT, "Key was used for a different sale"
                )
            return await _order_response(conn, old, replayed=True)

        wh = await orders_repo.get_warehouse_by_id(conn, branch)
        if wh is None or wh["is_virtual"]:
            raise_api_error(422, ErrorCode.VIRTUAL_WAREHOUSE_FORBIDDEN, "Not a sales branch")
        found = {r["id"]: r for r in await orders_repo.get_priced_variants(conn, list(wanted))}
        if set(found) != set(wanted):
            raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Unknown or inactive variant")

        line_totals = [int(found[v]["sale_price"]) * q for v, q in wanted.items()]
        subtotal = sum(line_totals)
        order_id = await repo.insert_pos_order(
            conn,
            order_code=code,
            warehouse_id=branch,
            cashier_id=user.user_id,
            subtotal_vnd=subtotal,
            ip_hmac=ip_hmac,
            customer_phone=body.customer_phone,
        )

        discount = 0
        if voucher_code:
            try:
                discount = await repo.redeem_voucher(conn, voucher_code, order_id, subtotal)
            except asyncpg.PostgresError as exc:
                _raise_rpc(exc)
            voucher = await orders_repo.get_voucher_by_code(conn, voucher_code)
            assert voucher is not None  # the RPC has just locked it
            await orders_repo.apply_discount(
                conn,
                order_id,
                voucher_id=voucher["id"],
                discount_vnd=discount,
                total_vnd=subtotal - discount,
            )

        shares = orders_service.allocate_discount(line_totals, discount)
        await orders_repo.insert_order_items(
            conn,
            order_id,
            [
                (v, q, int(found[v]["sale_price"]), int(found[v]["unit_cost"]), share)
                for (v, q), share in zip(wanted.items(), shares, strict=True)
            ],
        )
        try:
            await repo.deduct_stock(conn, _stock_json(wanted, branch), order_id)
        except asyncpg.PostgresError as exc:
            _raise_rpc(exc)

        # Shared PR-3 path: attempt + ledger + paid_at + receipt signature.
        await payments_service.record_offline_payment(conn, order_id, body.payment_method)
        await repo.complete_order(conn, order_id)
        order = await repo.get_order_by_code(conn, code)
        assert order is not None
        return await _order_response(conn, order, replayed=False)


# ------------------------------------------------------------- return / exchange
async def exchange(
    pool: asyncpg.Pool, user: CurrentUser, order_id: UUID, body: PosExchangeRequest
) -> PosExchangeResponse:
    if len({i.order_item_id for i in body.items}) != len(body.items):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Each order line may appear only once")
    exchange_id = uuid5(NAMESPACE_URL, f"koma:pos-exchange:{order_id}:{body.idempotency_key}")
    reason = body.reason.strip()

    async with pool.acquire() as conn, conn.transaction():
        order = await payments_repo.lock_order(conn, order_id)  # serialises all returns
        if order is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
        branch: UUID = order["warehouse_id"]
        enforce_branch_scope(user, branch)

        old = await repo.get_exchange(conn, exchange_id)
        if old is not None:
            stored = {
                (r["order_item_id"], int(r["qty"]), r["condition"], r["exchange_variant_id"])
                for r in await repo.get_exchange_items(conn, exchange_id)
            }
            paid = None
            for method in ("CASH", "POS_QR"):
                key = payments_service.exchange_key(order_id, exchange_id)
                paid = paid or await payments_repo.get_attempt_by_key(conn, method, key)
            if (
                stored != _request_keys(body.items)
                or old["reason"] != reason
                or (paid is not None and paid["provider"] != body.payment_method)
            ):
                raise_api_error(
                    409, ErrorCode.IDEMPOTENCY_CONFLICT, "Key was used for a different return"
                )
            return PosExchangeResponse(
                exchange_id=exchange_id,
                order_id=order_id,
                type=old["type"],
                refund_vnd=int(old["refund_vnd"]),
                surcharge_vnd=int(paid["amount_vnd"]) if paid else 0,
                order_status=order["status"],
                payment_status=order["payment_status"],
                replayed=True,
            )

        if (
            order["status"] not in _RETURNABLE_STATUS
            or order["payment_status"] not in _RETURNABLE_PAYMENT
        ):
            raise_api_error(409, ErrorCode.CONFLICT, "Order is not eligible for return")

        lines = {ln["id"]: ln for ln in await repo.get_order_lines(conn, order_id)}
        returned = await repo.returned_quantities(conn, order_id)
        new_ids = [i.exchange_variant_id for i in body.items if i.exchange_variant_id]
        prices: dict[UUID, int] = {}
        if new_ids:
            rows = await orders_repo.get_priced_variants(conn, new_ids)
            prices = {r["id"]: int(r["sale_price"]) for r in rows}
            if set(prices) != set(new_ids):
                raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Unknown exchange variant")

        credits: list[int] = []
        new_goods = 0
        for item in body.items:
            line = lines.get(item.order_item_id)
            if line is None:
                raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Line is not part of this order")
            bought = int(line["qty"])
            net = int(line["unit_price"]) * bought - int(line["voucher_discount_allocated"])
            before = returned.get(item.order_item_id, 0)
            if before + item.qty > bought:
                raise_api_error(409, ErrorCode.CONFLICT, "Return quantity exceeds purchase")
            credits.append(line_credit(net, bought, before, item.qty))
            returned[item.order_item_id] = before + item.qty
            if item.exchange_variant_id:
                new_goods += replacement_value(
                    prices[item.exchange_variant_id],
                    int(line["unit_price"]),
                    item.qty,
                    credits[-1],
                )

        refund, surcharge = settle(sum(credits), new_goods)
        captured, refunded = await payments_repo.ledger_totals(conn, order_id)
        if refund > captured - refunded:
            raise_api_error(409, ErrorCode.CONFLICT, "Refund exceeds the amount collected")

        kind = "EXCHANGE" if new_ids else "RETURN"
        await repo.insert_exchange(
            conn,
            exchange_id=exchange_id,
            order_id=order_id,
            processed_by=user.user_id,
            warehouse_id=branch,
            is_defective=any(i.condition == "DEFECTIVE" for i in body.items),
            refund_vnd=refund,
            kind=kind,
            reason=reason,
        )
        shares = orders_service.allocate_discount(credits, refund)
        await repo.insert_exchange_items(
            conn,
            [
                (
                    exchange_id,
                    i.order_item_id,
                    lines[i.order_item_id]["variant_id"],
                    i.qty,
                    i.condition,
                    share,
                    i.exchange_variant_id,
                )
                for i, share in zip(body.items, shares, strict=True)
            ],
        )

        try:
            # Sorted by variant to keep a stable lock order.
            for i in sorted(body.items, key=lambda x: str(lines[x.order_item_id]["variant_id"])):
                variant_id = lines[i.order_item_id]["variant_id"]
                key = f"ret:{exchange_id}:{i.order_item_id}"
                await repo.adjust_stock(
                    conn,
                    warehouse_id=branch,
                    variant_id=variant_id,
                    delta=i.qty,
                    reason_code="CORRECTION",
                    actor_id=user.user_id,
                    note=f"POS return {exchange_id}",
                    key=key,
                )
                if i.condition == "DEFECTIVE":
                    await repo.adjust_stock(
                        conn,
                        warehouse_id=branch,
                        variant_id=variant_id,
                        delta=-i.qty,
                        reason_code="DAMAGE_QUARANTINE",
                        actor_id=user.user_id,
                        note=f"POS defective return {exchange_id}",
                        key=f"{key}:q",
                    )
            outgoing = merge_items(
                [(i.exchange_variant_id, i.qty) for i in body.items if i.exchange_variant_id]
            )
            if outgoing:
                # ref = exchange id, NOT order id: the RPC would treat that as already deducted.
                await repo.deduct_stock(conn, _stock_json(outgoing, branch), exchange_id)
        except asyncpg.PostgresError as exc:
            _raise_rpc(exc)

        if surcharge:
            await payments_service.record_exchange_surcharge(
                conn, order_id, exchange_id, body.payment_method, surcharge
            )
        if refund:
            await payments_service.sync_order_refunds(conn, order_id)
        everything_back = all(returned.get(k, 0) >= int(v["qty"]) for k, v in lines.items())
        # A customer who ever took a replacement still holds goods from this order.
        if everything_back and not await repo.has_exchange(conn, order_id):
            await repo.mark_returned(conn, order_id)
        await payments_service.audit_order_event(
            conn,
            f"POS_{kind}",
            order_id,
            {
                "exchange_id": str(exchange_id),
                "staff_id": str(user.user_id),
                "refund_vnd": refund,
                "surcharge_vnd": surcharge,
            },
        )
        after = await payments_repo.get_order(conn, order_id)
        assert after is not None

    return PosExchangeResponse(
        exchange_id=exchange_id,
        order_id=order_id,
        type=kind,
        refund_vnd=refund,
        surcharge_vnd=surcharge,
        order_status=after["status"],
        payment_status=after["payment_status"],
    )


# ------------------------------------------------------------- shift summary
def build_summary(
    *,
    business_date: date,
    warehouse_id: UUID,
    own_only: bool,
    sales: list[dict],
    returns: list[dict],
) -> ShiftSummaryResponse:
    by_method: dict[str, int] = {}
    for row in sales:
        by_method[row["provider"]] = by_method.get(row["provider"], 0) + int(row["total"])
    for row in returns:
        if row["provider"]:
            by_method[row["provider"]] = by_method.get(row["provider"], 0) + int(row["surcharge"])
    refund = sum(int(r["refund"]) for r in returns)
    return ShiftSummaryResponse(
        business_date=business_date,
        warehouse_id=warehouse_id,
        scope="SELF" if own_only else "BRANCH",
        order_count=sum(int(r["orders"]) for r in sales),
        gross_vnd=sum(int(r["gross"]) for r in sales),
        discount_vnd=sum(int(r["discount"]) for r in sales),
        sales_vnd=sum(int(r["total"]) for r in sales),
        payments=[ShiftPayment(method=m, amount_vnd=a) for m, a in sorted(by_method.items())],
        return_count=sum(int(r["n"]) for r in returns if r["type"] == "RETURN"),
        exchange_count=sum(int(r["n"]) for r in returns if r["type"] == "EXCHANGE"),
        surcharge_vnd=sum(int(r["surcharge"]) for r in returns),
        refund_vnd=refund,
        net_collected_vnd=sum(by_method.values()) - refund,
    )


async def shift_summary(
    pool: asyncpg.Pool, user: CurrentUser, day: date | None, warehouse_id: UUID | None
) -> ShiftSummaryResponse:
    branch = resolve_branch(user, warehouse_id)
    day = day or datetime.now(VN_TZ).date()
    own_only = user.role == UserRole.POS_STAFF
    staff = user.user_id if own_only else None
    start, end = vn_day_range(day)
    async with pool.acquire() as conn:
        sales = await repo.shift_sales(conn, branch, staff, start, end)
        returns = await repo.shift_returns(conn, branch, staff, start, end)
    return build_summary(
        business_date=day,
        warehouse_id=branch,
        own_only=own_only,
        sales=[dict(r) for r in sales],
        returns=[dict(r) for r in returns],
    )
