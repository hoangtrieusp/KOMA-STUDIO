"""Business logic for the orders module: cart, checkout, history, cancel, receipts."""

import json
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import NoReturn
from uuid import UUID

import asyncpg
from koma_contracts import ErrorCode, UserRole

from app.core.config import get_settings
from app.core.deps import CurrentUser, enforce_branch_scope, raise_api_error
from app.core.receipt_pdf import ReceiptLineItem, ReceiptPdfPayload, render_receipt_pdf
from app.core.receipt_signer import sign_order_receipt, verify_order_receipt
from app.modules.orders import repo
from app.modules.orders.schemas import (
    CancelOrderRequest,
    CartItemOut,
    CartResponse,
    CartUpsertRequest,
    CheckoutRequest,
    CheckoutResponse,
    ModulePingResponse,
    OrderDetail,
    OrderItemOut,
    OrderListResponse,
    OrderSummary,
    PublicVoucherItem,
    PublicVoucherListResponse,
    ReceiptVerifyResponse,
    ReturnOrderRequest,
    ReturnOrderResponse,
    VoucherValidateRequest,
    VoucherValidateResponse,
)

# --- Business constants ---

CHANNEL_WEB = "WEB"

# Order status
ORDER_PENDING = "PENDING_PAYMENT"
ORDER_COMPLETED = "COMPLETED"
ORDER_CANCELLED = "CANCELLED"
ORDER_RETURNED = "RETURNED"

# Payment status
PAY_UNPAID = "UNPAID"
PAY_PAID = "PAID"
PAY_PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED"
PAY_REFUNDED = "REFUNDED"

# Fulfillment
SHIP_WAREHOUSE_CODE = "HUB-HCM"
BOPIS_CODES = frozenset({"HCM-TD"})

PAYOS_TTL_MINUTES = 15
COD_TTL_MINUTES = 24 * 60
SHIPPING_FEE_VND = 30_000
FREE_SHIPPING_MIN_VND = 500_000

_CONFLICT = ErrorCode.CONFLICT


@dataclass(frozen=True, slots=True)
class PricedLine:
    """A cart line priced from the DB (never from client input)."""

    variant_id: UUID
    sku: str
    product_name: str
    color: str | None
    size: str | None
    qty: int
    unit_price: int
    unit_cost: int
    line_total: int
    image_key: str | None


def get_ping_payload(module_name: str) -> ModulePingResponse:
    return ModulePingResponse(module=module_name)


# ------------------------------------------------------------------ pure helpers
def compute_shipping_fee(fulfillment: str, subtotal_vnd: int) -> int:
    if fulfillment == "BOPIS" or subtotal_vnd >= FREE_SHIPPING_MIN_VND:
        return 0
    return SHIPPING_FEE_VND


def preview_voucher_discount(subtotal_vnd: int, voucher: asyncpg.Record | None) -> int:
    """Read-only mirror of redeem_voucher_atomic for cart preview. Checkout uses the RPC."""
    if voucher is None or not voucher["is_active"]:
        return 0
    now = datetime.now(UTC)
    if now < voucher["start_at"] or now > voucher["end_at"]:
        return 0
    if subtotal_vnd < int(voucher["min_order_vnd"]):
        return 0
    limit = voucher["usage_limit"]
    if limit is not None and int(voucher["used_count"]) >= int(limit):
        return 0
    value = int(voucher["discount_value"])
    discount = subtotal_vnd * value // 100 if voucher["discount_type"] == "PERCENT" else value
    cap = voucher["max_discount_vnd"]
    if cap is not None:
        discount = min(discount, int(cap))
    return max(0, min(discount, subtotal_vnd))


async def validate_voucher(
    pool: asyncpg.Pool, body: VoucherValidateRequest
) -> VoucherValidateResponse:
    """Validate a voucher code and preview its discount without redeeming it."""
    code = body.code.strip().upper()
    if not code:
        return VoucherValidateResponse(
            valid=False, code="", discount_vnd=0, message="Vui lòng nhập mã giảm giá."
        )

    async with pool.acquire() as conn:
        voucher = await repo.get_voucher_by_code(conn, code)

    if voucher is None:
        return VoucherValidateResponse(
            valid=False, code=code, discount_vnd=0, message="Mã giảm giá không tồn tại."
        )
    if not voucher["is_active"]:
        return VoucherValidateResponse(
            valid=False, code=code, discount_vnd=0, message="Mã giảm giá hiện không còn hiệu lực."
        )
    now = datetime.now(UTC)
    if now < voucher["start_at"] or now > voucher["end_at"]:
        return VoucherValidateResponse(
            valid=False,
            code=code,
            discount_vnd=0,
            message="Mã giảm giá chưa bắt đầu hoặc đã hết hạn.",
        )
    min_order = int(voucher["min_order_vnd"])
    if body.subtotal_vnd < min_order:
        return VoucherValidateResponse(
            valid=False,
            code=code,
            discount_vnd=0,
            message=f"Đơn hàng cần tối thiểu {min_order:,}đ để áp dụng mã này.",
        )
    limit = voucher["usage_limit"]
    if limit is not None and int(voucher["used_count"]) >= int(limit):
        return VoucherValidateResponse(
            valid=False, code=code, discount_vnd=0, message="Mã giảm giá đã hết lượt sử dụng."
        )

    discount = preview_voucher_discount(body.subtotal_vnd, voucher)
    return VoucherValidateResponse(
        valid=discount > 0,
        code=code,
        discount_vnd=discount,
        message=None if discount > 0 else "Mã giảm giá không áp dụng cho giá trị đơn hàng này.",
    )


async def list_public_vouchers(pool: asyncpg.Pool) -> PublicVoucherListResponse:
    """Return active, currently valid, non-exhausted vouchers for the storefront campaign hub."""
    async with pool.acquire() as conn:
        rows = await repo.list_public_vouchers(conn, limit=12)
    items = [
        PublicVoucherItem(
            code=str(r["code"]),
            discount_type=str(r["discount_type"]),
            discount_value=int(r["discount_value"]),
            min_order_vnd=int(r["min_order_vnd"] or 0),
            max_discount_vnd=(
                int(r["max_discount_vnd"]) if r["max_discount_vnd"] is not None else None
            ),
            start_at=r["start_at"],
            end_at=r["end_at"],
            usage_limit=int(r["usage_limit"]) if r["usage_limit"] is not None else None,
            used_count=int(r["used_count"] or 0),
        )
        for r in rows
    ]
    return PublicVoucherListResponse(server_now=datetime.now(UTC), items=items)


def allocate_discount(line_totals: list[int], discount_vnd: int) -> list[int]:
    """Spread a voucher discount proportionally; the remainder goes to the last line."""
    subtotal = sum(line_totals)
    if discount_vnd <= 0 or subtotal <= 0:
        return [0] * len(line_totals)
    shares = [discount_vnd * t // subtotal for t in line_totals]
    shares[-1] += discount_vnd - sum(shares)
    return shares


def _generate_order_code() -> str:
    return f"KOMA-{datetime.now(UTC):%y%m%d}-{secrets.token_hex(3).upper()}"


def _receipt_secret() -> str:
    # TODO: ask SV1 for a dedicated RECEIPT_SIGNING_KEY in app.core.config.
    return get_settings().pii_hmac_key.get_secret_value()


def _iso(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat()


def _raise_rpc_error(exc: asyncpg.PostgresError) -> NoReturn:
    """Map atomic-RPC RAISE EXCEPTION messages to ErrorEnvelope responses."""
    msg = getattr(exc, "message", None) or str(exc)
    if msg.startswith("INSUFFICIENT_STOCK"):
        raise_api_error(409, _CONFLICT, "Insufficient stock for one or more items")
    if msg.startswith("INVENTORY_NOT_FOUND"):
        raise_api_error(409, _CONFLICT, "Item is not stocked at the selected location")
    if msg.startswith(("INVALID_QTY", "EMPTY_ITEMS")):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Invalid item quantity")
    if msg.startswith("VOUCHER_NOT_FOUND"):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Voucher code does not exist")
    if msg.startswith("VOUCHER_INACTIVE_OR_EXPIRED"):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Voucher is inactive or expired")
    if msg.startswith("VOUCHER_MIN_ORDER_NOT_MET"):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Order does not meet voucher minimum")
    if msg.startswith(("VOUCHER_USAGE_LIMIT_REACHED", "VOUCHER_PER_USER_LIMIT_REACHED")):
        raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Voucher usage limit reached")
    raise exc


# ------------------------------------------------------------------------ cart
def _parse_cart(row: asyncpg.Record | None) -> dict[UUID, int]:
    if row is None:
        return {}
    raw = row["items_json"]
    items = json.loads(raw) if isinstance(raw, str) else raw
    cart: dict[UUID, int] = {}
    for it in items or []:
        try:
            vid = UUID(str(it["variant_id"]))
            qty = int(it["qty"])
        except (KeyError, ValueError, TypeError):
            continue
        if qty > 0:
            cart[vid] = cart.get(vid, 0) + qty
    return cart


async def _build_lines(
    conn: asyncpg.Connection, cart: dict[UUID, int], *, strict: bool
) -> list[PricedLine]:
    if not cart:
        return []
    rows = {r["id"]: r for r in await repo.get_priced_variants(conn, list(cart))}
    lines: list[PricedLine] = []
    for vid, qty in cart.items():
        r = rows.get(vid)
        if r is None:
            if strict:
                raise_api_error(
                    422, ErrorCode.VALIDATION_ERROR, "Some items are no longer available"
                )
            continue
        unit = int(r["sale_price"])
        lines.append(
            PricedLine(
                variant_id=vid,
                sku=r["sku"],
                product_name=r["product_name"],
                color=r["color"],
                size=r["size"],
                qty=qty,
                unit_price=unit,
                unit_cost=int(r["unit_cost"]),
                line_total=unit * qty,
                image_key=r["image_key"],
            )
        )
    return lines


async def get_cart(
    pool: asyncpg.Pool, user: CurrentUser, *, voucher_code: str | None
) -> CartResponse:
    async with pool.acquire() as conn:
        cart = _parse_cart(await repo.get_cart_row(conn, user.user_id))
        lines = await _build_lines(conn, cart, strict=False)
        subtotal = sum(ln.line_total for ln in lines)
        discount = 0
        code = voucher_code.strip().upper() if voucher_code else None
        if code:
            discount = preview_voucher_discount(
                subtotal, await repo.get_voucher_by_code(conn, code)
            )
    return CartResponse(
        items=[
            CartItemOut(
                variant_id=ln.variant_id,
                sku=ln.sku,
                product_name=ln.product_name,
                color=ln.color,
                size=ln.size,
                qty=ln.qty,
                unit_price_vnd=ln.unit_price,
                line_total_vnd=ln.line_total,
                image_key=ln.image_key,
            )
            for ln in lines
        ],
        subtotal_vnd=subtotal,
        discount_vnd=discount,
        total_vnd=subtotal - discount,
        voucher_code=code if discount else None,
    )


async def replace_cart_items(
    pool: asyncpg.Pool, user: CurrentUser, body: CartUpsertRequest
) -> CartResponse:
    merged: dict[UUID, int] = {}
    for it in body.items:
        merged[it.variant_id] = min(20, merged.get(it.variant_id, 0) + it.qty)

    async with pool.acquire() as conn, conn.transaction():
        await repo.lock_user_cart(conn, user.user_id)
        if merged:
            found = {r["id"] for r in await repo.get_priced_variants(conn, list(merged))}
            if found != set(merged):
                raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Unknown or inactive variant")
        row = await repo.get_cart_row(conn, user.user_id)
        payload = json.dumps([{"variant_id": str(v), "qty": q} for v, q in merged.items()])
        await repo.save_cart(conn, user.user_id, row["id"] if row else None, payload)
    return await get_cart(pool, user, voucher_code=None)


# -------------------------------------------------------------------- checkout
async def checkout(
    pool: asyncpg.Pool, user: CurrentUser, body: CheckoutRequest, *, ip_hmac: str
) -> CheckoutResponse:
    if body.fulfillment == "DELIVERY" and not (body.shipping_address or "").strip():
        raise_api_error(
            422, ErrorCode.VALIDATION_ERROR, "shipping_address is required for DELIVERY"
        )
    if body.fulfillment == "BOPIS" and body.pickup_warehouse_id is None:
        raise_api_error(
            422, ErrorCode.VALIDATION_ERROR, "pickup_warehouse_id is required for BOPIS"
        )

    ttl = PAYOS_TTL_MINUTES if body.payment_method == "PAYOS" else COD_TTL_MINUTES
    voucher_code = body.voucher_code.strip().upper() if body.voucher_code else None
    ref_code = body.ref_code.strip() if body.ref_code else None

    async with pool.acquire() as conn, conn.transaction():
        await repo.lock_user_cart(conn, user.user_id)
        cart_row = await repo.get_cart_row(conn, user.user_id)
        cart = _parse_cart(cart_row)
        if not cart:
            raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Cart is empty")
        lines = await _build_lines(conn, cart, strict=True)

        # Fulfilment warehouse: client never chooses freely (SPEC rule 6 spirit).
        if body.fulfillment == "BOPIS":
            assert body.pickup_warehouse_id is not None  # validated above
            wh = await repo.get_warehouse_by_id(conn, body.pickup_warehouse_id)
            if wh is None or wh["is_virtual"] or wh["code"] not in BOPIS_CODES:
                raise_api_error(422, ErrorCode.VALIDATION_ERROR, "Store does not support BOPIS")
        else:
            wh = await repo.get_warehouse_by_code(conn, SHIP_WAREHOUSE_CODE)
            if wh is None:
                raise_api_error(503, ErrorCode.SERVICE_UNAVAILABLE, "Fulfilment hub unavailable")
        warehouse_id: UUID = wh["id"]

        subtotal = sum(ln.line_total for ln in lines)
        shipping = compute_shipping_fee(body.fulfillment, subtotal)

        order_code = _generate_order_code()
        order_id = await repo.insert_order(
            conn,
            order_code=order_code,
            user_id=user.user_id,
            channel=CHANNEL_WEB,
            fulfillment_method=body.fulfillment,
            warehouse_id=warehouse_id,
            status=ORDER_PENDING,
            payment_status=PAY_UNPAID,
            subtotal_vnd=subtotal,
            shipping_fee_vnd=shipping,
            total_vnd=subtotal + shipping,
            shipping_recipient=body.receiver_name.strip(),
            shipping_address=(body.shipping_address or "").strip() or None,
            ip_hmac=ip_hmac,
            utm_source=body.utm_source,
            utm_medium=body.utm_medium,
            utm_campaign=body.utm_campaign,
            ref_code=ref_code,
        )

        discount = 0
        if voucher_code:
            try:
                discount = await repo.redeem_voucher(
                    conn, voucher_code, user.user_id, order_id, subtotal
                )
            except asyncpg.PostgresError as exc:
                _raise_rpc_error(exc)
            voucher = await repo.get_voucher_by_code(conn, voucher_code)
            if voucher is not None and discount > 0:
                await repo.apply_discount(
                    conn,
                    order_id,
                    voucher_id=voucher["id"],
                    discount_vnd=discount,
                    total_vnd=subtotal - discount + shipping,
                )

        shares = allocate_discount([ln.line_total for ln in lines], discount)
        await repo.insert_order_items(
            conn,
            order_id,
            [
                (ln.variant_id, ln.qty, ln.unit_price, ln.unit_cost, share)
                for ln, share in zip(lines, shares, strict=True)
            ],
        )

        try:
            await repo.reserve_stock(
                conn,
                json.dumps(
                    [
                        {
                            "variant_id": str(ln.variant_id),
                            "warehouse_id": str(warehouse_id),
                            "qty": ln.qty,
                        }
                        for ln in lines
                    ]
                ),
                order_id,
                ttl,
            )
        except asyncpg.PostgresError as exc:
            _raise_rpc_error(exc)

        if ref_code:
            partner = await repo.get_affiliate_partner(conn, ref_code)
            # Block self-referral commissions.
            if partner is not None and partner["user_id"] != user.user_id:
                net = subtotal - discount
                await repo.insert_attribution(
                    conn,
                    partner_id=partner["id"],
                    order_id=order_id,
                    ref_code=ref_code,
                    order_net_vnd=net,
                    commission_vnd=net * int(partner["commission_rate_bps"]) // 10_000,
                )

        await repo.save_cart(conn, user.user_id, cart_row["id"] if cart_row else None, "[]")
        expires_at = await repo.get_reservation_expiry(conn, order_id)

    return CheckoutResponse(
        order_id=order_id,
        order_code=order_code,
        status=ORDER_PENDING,
        payment_status=PAY_UNPAID,
        payment_method=body.payment_method,
        subtotal_vnd=subtotal,
        discount_vnd=discount,
        shipping_fee_vnd=shipping,
        total_vnd=subtotal - discount + shipping,
        reservation_expires_at=expires_at,
    )


# ------------------------------------------------------------------- order history
async def list_orders(
    pool: asyncpg.Pool, user: CurrentUser, *, page: int, page_size: int
) -> OrderListResponse:
    async with pool.acquire() as conn:
        rows = await repo.list_orders(
            conn, user.user_id, limit=page_size, offset=(page - 1) * page_size
        )
    return OrderListResponse(
        items=[
            OrderSummary(
                id=r["id"],
                order_code=r["order_code"],
                channel=r["channel"],
                status=r["status"],
                payment_status=r["payment_status"],
                total_vnd=int(r["total_vnd"]),
                created_at=r["created_at"],
                carrier_name=r["carrier_name"] if "carrier_name" in r else None,
                tracking_code=r["tracking_code"] if "tracking_code" in r else None,
                tracking_url=r["tracking_url"] if "tracking_url" in r else None,
                estimated_delivery_date=(
                    r["estimated_delivery_date"] if "estimated_delivery_date" in r else None
                ),
            )
            for r in rows
        ],
        total=int(rows[0]["total"]) if rows else 0,
        page=page,
        page_size=page_size,
    )


def _detail(o: asyncpg.Record, items: list[asyncpg.Record]) -> OrderDetail:
    return OrderDetail(
        id=o["id"],
        order_code=o["order_code"],
        channel=o["channel"],
        fulfillment_method=o["fulfillment_method"],
        status=o["status"],
        payment_status=o["payment_status"],
        total_vnd=int(o["total_vnd"]),
        created_at=o["created_at"],
        carrier_name=o["carrier_name"] if "carrier_name" in o else None,
        tracking_code=o["tracking_code"] if "tracking_code" in o else None,
        tracking_url=o["tracking_url"] if "tracking_url" in o else None,
        estimated_delivery_date=(
            o["estimated_delivery_date"] if "estimated_delivery_date" in o else None
        ),
        subtotal_vnd=int(o["subtotal_vnd"]),
        discount_vnd=int(o["discount_amount"]),
        shipping_fee_vnd=int(o["shipping_fee_vnd"]),
        voucher_code=o["voucher_code"],
        warehouse_code=o["warehouse_code"],
        paid_at=o["paid_at"],
        has_receipt_signature=bool(o["receipt_signature"]),
        items=[
            OrderItemOut(
                id=i["id"],
                variant_id=i["variant_id"],
                sku=i["sku"],
                product_name=i["product_name"],
                qty=int(i["qty"]),
                unit_price_vnd=int(i["unit_price"]),
                line_total_vnd=int(i["unit_price"]) * int(i["qty"]),
            )
            for i in items
        ],
    )


async def get_order(pool: asyncpg.Pool, user: CurrentUser, order_id: UUID) -> OrderDetail:
    async with pool.acquire() as conn:
        # Ownership is part of the query: other users' orders look like 404, not 403.
        o = await repo.get_order(conn, order_id, user.user_id)
        if o is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
        items = await repo.get_order_items(conn, order_id)
    return _detail(o, items)


# ---------------------------------------------------------------------- cancel
async def cancel_order(
    pool: asyncpg.Pool, user: CurrentUser, order_id: UUID, body: CancelOrderRequest
) -> OrderDetail:
    async with pool.acquire() as conn, conn.transaction():
        o = await repo.get_order(conn, order_id, user.user_id, for_update=True)
        if o is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
        if o["status"] != ORDER_PENDING or o["payment_status"] == PAY_PAID:
            raise_api_error(409, _CONFLICT, "Only unpaid pending orders can be cancelled")
        for rid in await repo.list_active_reservation_ids(conn, order_id):
            try:
                await repo.release_reservation(conn, rid, "ORDER_CANCELLED")
            except asyncpg.PostgresError as exc:
                _raise_rpc_error(exc)
        await repo.mark_cancelled(
            conn, order_id, status=ORDER_CANCELLED, reason=body.reason.strip()
        )
        o = await repo.get_order(conn, order_id, user.user_id)
        items = await repo.get_order_items(conn, order_id)
    assert o is not None
    return _detail(o, items)


# ---------------------------------------------------------------------- return
async def request_return(
    pool: asyncpg.Pool, user: CurrentUser, order_id: UUID, body: ReturnOrderRequest
) -> ReturnOrderResponse:
    async with pool.acquire() as conn, conn.transaction():
        o = await repo.get_order(conn, order_id, user.user_id, for_update=True)
        if o is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
        if o["status"] not in ("DELIVERED", ORDER_COMPLETED):
            raise_api_error(
                409,
                _CONFLICT,
                "Only delivered or completed orders can request a return",
            )
        warehouse_id = await repo.get_order_warehouse_id(conn, order_id)
        if warehouse_id is None:
            raise_api_error(404, ErrorCode.NOT_FOUND, "Order warehouse not found")

        order_items = {row["id"]: row for row in await repo.get_order_items(conn, order_id)}
        seen: set[UUID] = set()
        refund_vnd = 0
        for req_item in body.items:
            if req_item.order_item_id in seen:
                raise_api_error(
                    422, ErrorCode.VALIDATION_ERROR, "Duplicate order_item_id in return request"
                )
            seen.add(req_item.order_item_id)
            oi = order_items.get(req_item.order_item_id)
            if oi is None:
                raise_api_error(
                    422, ErrorCode.VALIDATION_ERROR, "Order item does not belong to this order"
                )
            ordered_qty = int(oi["qty"])
            if req_item.qty > ordered_qty:
                raise_api_error(
                    422, ErrorCode.VALIDATION_ERROR, "Return quantity exceeds purchased quantity"
                )
            line_gross = int(oi["unit_price"]) * req_item.qty
            alloc = int(oi["voucher_discount_allocated"] or 0)
            prorated_disc = (alloc * req_item.qty) // ordered_qty if ordered_qty > 0 else 0
            refund_vnd += max(0, line_gross - prorated_disc)

        row = await repo.insert_return_request(
            conn,
            order_id=order_id,
            warehouse_id=warehouse_id,
            is_defective=body.is_defective,
            refund_vnd=refund_vnd,
            reason=body.reason.strip(),
        )
        await repo.mark_return_requested(conn, order_id)

    return ReturnOrderResponse(
        id=row["id"],
        order_id=row["order_id"],
        type=row["type"],
        status=row["status"],
        is_defective=bool(row["is_defective"]),
        refund_vnd=int(row["refund_vnd"]),
        reason=row["reason"],
        created_at=row["created_at"],
    )


# --------------------------------------------------------------------- receipts
async def sign_receipt(conn: asyncpg.Connection, order_id: UUID) -> str:
    """Sign + persist the receipt. Called by payments (payOS webhook) / POS once paid.

    Must run in the same transaction that sets orders.paid_at, so the signed
    paid_at_iso is exactly the stored value.
    """
    o = await repo.get_order_for_signing(conn, order_id)
    if o is None or o["paid_at"] is None:
        raise_api_error(409, _CONFLICT, "Order is not paid; cannot sign receipt")
    signature = sign_order_receipt(
        order_code=o["order_code"],
        total_vnd=int(o["total_vnd"]),
        warehouse_code=o["warehouse_code"],
        paid_at_iso=_iso(o["paid_at"]),
        channel=o["channel"],
        secret_key=_receipt_secret(),
    )
    await repo.store_receipt_signature(conn, order_id, signature)
    return signature


_STAFF = (UserRole.POS_STAFF, UserRole.STORE_MANAGER, UserRole.SUPER_ADMIN)


async def _staff_receipt_order(
    conn: asyncpg.Connection, user: CurrentUser, order_id: UUID
) -> asyncpg.Record:
    """Owner, or staff of the order's branch. Everyone else gets 404."""
    o = await repo.get_receipt_order(conn, order_id)
    if o is not None and o["user_id"] == user.user_id:
        return o
    if o is None or user.role not in _STAFF:
        raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
    enforce_branch_scope(user, o["warehouse_id"])
    return o


async def receipt_pdf(pool: asyncpg.Pool, user: CurrentUser, order_id: UUID) -> tuple[str, bytes]:
    async with pool.acquire() as conn:
        o = await _staff_receipt_order(conn, user, order_id)
        if not o["receipt_signature"] or o["paid_at"] is None:
            raise_api_error(409, _CONFLICT, "Order has no signed receipt yet")
        items = await repo.get_receipt_items(conn, order_id)
    origin = get_settings().cors_origin_list[0]
    payload = ReceiptPdfPayload(
        order_code=o["order_code"],
        issued_at=o["paid_at"],
        branch_name=o["warehouse_name"],
        channel=o["channel"],
        customer_masked_info="Khách lẻ" if o["user_id"] is None else "Khách thành viên",
        items=[
            ReceiptLineItem(
                sku=i["sku"],
                name=i["product_name"],
                quantity=int(i["qty"]),
                unit_price_vnd=int(i["unit_price"]),
                discount_vnd=int(i["voucher_discount_allocated"]),
            )
            for i in items
        ],
        subtotal_vnd=int(o["subtotal_vnd"]),
        discount_total_vnd=int(o["discount_amount"]),
        shipping_fee_vnd=int(o["shipping_fee_vnd"]),
        total_vnd=int(o["total_vnd"]),
        verify_url=f"{origin}/verify?code={o['order_code']}",
        receipt_signature=o["receipt_signature"],
    )
    return o["order_code"], render_receipt_pdf(payload)


def _build_receipt_verify(o: asyncpg.Record) -> ReceiptVerifyResponse:
    signature: str | None = o["receipt_signature"]
    if not signature or o["paid_at"] is None:
        return ReceiptVerifyResponse(order_code=o["order_code"], valid=False)
    valid = verify_order_receipt(
        signature=signature,
        order_code=o["order_code"],
        total_vnd=int(o["total_vnd"]),
        warehouse_code=o["warehouse_code"],
        paid_at_iso=_iso(o["paid_at"]),
        channel=o["channel"],
        secret_key=_receipt_secret(),
    )
    parts = signature.split(":", 1)
    digest = parts[1] if len(parts) > 1 else signature
    return ReceiptVerifyResponse(
        order_code=o["order_code"],
        valid=valid,
        signature_version=parts[0],
        signature_fingerprint=digest[:16],
        total_vnd=int(o["total_vnd"]),
        paid_at=o["paid_at"],
        channel=o["channel"],
        warehouse_code=o["warehouse_code"],
    )


async def verify_receipt(
    pool: asyncpg.Pool, user: CurrentUser, order_id: UUID
) -> ReceiptVerifyResponse:
    async with pool.acquire() as conn:
        o = await repo.get_order(conn, order_id, user.user_id)
        if o is None:
            if user.role not in _STAFF:
                raise_api_error(404, ErrorCode.NOT_FOUND, "Order not found")
            o = await _staff_receipt_order(conn, user, order_id)
    return _build_receipt_verify(o)


async def verify_receipt_public(pool: asyncpg.Pool, order_code: str) -> ReceiptVerifyResponse:
    async with pool.acquire() as conn:
        o = await repo.get_order_by_code(conn, order_code)
    if o is None:
        raise_api_error(404, ErrorCode.NOT_FOUND, "Không tìm thấy chứng từ cho mã đơn hàng này.")
    return _build_receipt_verify(o)
