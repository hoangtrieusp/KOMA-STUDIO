"""Unit tests for customer return request flow (POST /api/v1/orders/{order_id}/return)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, cast
from uuid import uuid4

import pytest
from app.core.deps import CurrentUser, UserRole
from app.modules.orders import service
from app.modules.orders.schemas import ReturnItemIn, ReturnOrderRequest
from fastapi import HTTPException
from tests.contracts.fakes import FakePool

USER_ID = uuid4()
ORDER_ID = uuid4()
WH_ID = uuid4()
ITEM_ID = uuid4()
RETURN_ID = uuid4()


def _user() -> CurrentUser:
    return CurrentUser(
        user_id=USER_ID,
        email="buyer@koma.studio",
        role=UserRole.CUSTOMER,
        branch_id=None,
        warehouse_code=None,
        token_version=1,
    )


def _order_row(status: str = "DELIVERED") -> dict[str, Any]:
    return {
        "id": ORDER_ID,
        "order_code": "KOMA-RET-001",
        "channel": "WEB",
        "fulfillment_method": "DELIVERY",
        "status": status,
        "payment_status": "PAID",
        "subtotal_vnd": 600_000,
        "discount_amount": 100_000,
        "shipping_fee_vnd": 0,
        "total_vnd": 500_000,
        "voucher_code": "SALE100",
        "warehouse_code": "HCM-TD",
        "paid_at": datetime(2026, 12, 20, 8, 0, tzinfo=UTC),
        "receipt_signature": "v1:sig",
        "created_at": datetime(2026, 12, 20, 7, 50, tzinfo=UTC),
    }


def _item_row(qty: int = 2, unit_price: int = 300_000, disc_alloc: int = 100_000) -> dict[str, Any]:
    return {
        "id": ITEM_ID,
        "variant_id": uuid4(),
        "sku": "KM-TEE-M",
        "product_name": "KOMA Oversized Tee",
        "qty": qty,
        "unit_price": unit_price,
        "voucher_discount_allocated": disc_alloc,
    }


@pytest.mark.asyncio
async def test_request_return_order_not_found() -> None:
    pool = FakePool(lambda _q, _a: None)
    body = ReturnOrderRequest(
        reason="Size không vừa",
        items=[ReturnItemIn(order_item_id=ITEM_ID, qty=1)],
    )
    with pytest.raises(HTTPException) as exc:
        await service.request_return(cast(Any, pool), _user(), ORDER_ID, body)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_request_return_rejects_undelivered_order() -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.orders" in query:
            return _order_row(status="SHIPPING")
        return None

    pool = FakePool(handler)
    body = ReturnOrderRequest(
        reason="Đổi ý",
        items=[ReturnItemIn(order_item_id=ITEM_ID, qty=1)],
    )
    with pytest.raises(HTTPException) as exc:
        await service.request_return(cast(Any, pool), _user(), ORDER_ID, body)
    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_request_return_rejects_duplicate_item() -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "SELECT warehouse_id FROM public.orders" in query:
            return WH_ID
        if "FROM public.orders" in query:
            return _order_row()
        if "FROM public.order_items" in query:
            return [_item_row()]
        return None

    pool = FakePool(handler)
    body = ReturnOrderRequest(
        reason="Lỗi vải",
        items=[
            ReturnItemIn(order_item_id=ITEM_ID, qty=1),
            ReturnItemIn(order_item_id=ITEM_ID, qty=1),
        ],
    )
    with pytest.raises(HTTPException) as exc:
        await service.request_return(cast(Any, pool), _user(), ORDER_ID, body)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_request_return_rejects_unknown_item() -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "SELECT warehouse_id FROM public.orders" in query:
            return WH_ID
        if "FROM public.orders" in query:
            return _order_row()
        if "FROM public.order_items" in query:
            return [_item_row()]
        return None

    pool = FakePool(handler)
    body = ReturnOrderRequest(
        reason="Sai mẫu",
        items=[ReturnItemIn(order_item_id=uuid4(), qty=1)],
    )
    with pytest.raises(HTTPException) as exc:
        await service.request_return(cast(Any, pool), _user(), ORDER_ID, body)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_request_return_rejects_qty_above_ordered() -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "SELECT warehouse_id FROM public.orders" in query:
            return WH_ID
        if "FROM public.orders" in query:
            return _order_row()
        if "FROM public.order_items" in query:
            return [_item_row(qty=2)]
        return None

    pool = FakePool(handler)
    body = ReturnOrderRequest(
        reason="Trả dư",
        items=[ReturnItemIn(order_item_id=ITEM_ID, qty=3)],
    )
    with pytest.raises(HTTPException) as exc:
        await service.request_return(cast(Any, pool), _user(), ORDER_ID, body)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_request_return_prorates_discount_and_marks_order() -> None:
    captured_refund: list[int] = []
    marked_return_requested = False

    def handler(query: str, args: tuple[Any, ...]) -> Any:
        nonlocal marked_return_requested
        if "SELECT warehouse_id FROM public.orders" in query:
            return WH_ID
        if "FROM public.orders" in query:
            return _order_row(status="COMPLETED")
        if "FROM public.order_items" in query:
            return [_item_row(qty=2, unit_price=300_000, disc_alloc=100_000)]
        if "INSERT INTO public.returns_exchanges" in query:
            # args: (order_id, warehouse_id, is_defective, refund_vnd, reason)
            captured_refund.append(int(args[3]))
            return {
                "id": RETURN_ID,
                "order_id": ORDER_ID,
                "type": "RETURN",
                "status": "REQUESTED",
                "is_defective": bool(args[2]),
                "refund_vnd": int(args[3]),
                "reason": args[4],
                "created_at": datetime(2026, 12, 24, 9, 0, tzinfo=UTC),
            }
        if "SET status = 'RETURN_REQUESTED'" in query:
            marked_return_requested = True
            return None
        return None

    pool = FakePool(handler)
    body = ReturnOrderRequest(
        reason="Lỗi đường may ở tay áo",
        is_defective=True,
        items=[ReturnItemIn(order_item_id=ITEM_ID, qty=1, condition="DEFECTIVE")],
    )
    res = await service.request_return(cast(Any, pool), _user(), ORDER_ID, body)

    # 1 * 300_000 - (100_000 * 1 // 2) = 250_000
    assert captured_refund == [250_000]
    assert res.refund_vnd == 250_000
    assert res.status == "REQUESTED"
    assert res.is_defective is True
    assert marked_return_requested is True
