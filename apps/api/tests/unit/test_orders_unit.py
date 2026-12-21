"""Unit tests for the orders module (cart, checkout, receipts).

Pure unit tests with a fake asyncpg pool (no database). Role names (UserRole.*) and ErrorCode
members must match koma_contracts.
"""

import json
import uuid
from datetime import UTC, datetime

import asyncpg
import pytest
from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.core.receipt_signer import sign_order_receipt, verify_order_receipt
from app.modules.orders import service as ord_service
from app.modules.orders.router import router as ord_router
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from koma_contracts import UserRole

BRANCH_A, BRANCH_B = uuid.uuid4(), uuid.uuid4()


class FakeConn:
    def __init__(self, rows=None, fetchval=None, raises=None):
        self.rows, self._fv, self.raises, self.calls = rows or [], fetchval, raises, []

    async def execute(self, sql, *a):
        self.calls.append(("execute", sql))
        return "OK"

    async def fetch(self, sql, *a):
        self.calls.append(("fetch", sql))
        return self.rows

    async def fetchrow(self, sql, *a):
        self.calls.append(("fetchrow", sql))
        return self.rows[0] if self.rows else None

    async def fetchval(self, sql, *a):
        self.calls.append(("fetchval", sql, a))
        if self.raises:
            raise self.raises
        return self._fv

    def transaction(self):
        class T:
            async def __aenter__(s):
                return s

            async def __aexit__(s, *e):
                return False

        return T()


class FakePool:
    def __init__(self, conn):
        self.conn = conn

    def acquire(self):
        c = self.conn

        class A:
            async def __aenter__(s):
                return c

            async def __aexit__(s, *e):
                return False

        return A()


def app_for(user, conn):
    app = FastAPI()
    app.include_router(ord_router, prefix="/api/v1")
    app.dependency_overrides[get_db_pool] = lambda: FakePool(conn)

    async def _db_user():
        return user

    app.dependency_overrides[get_current_user] = _db_user
    return TestClient(app, raise_server_exceptions=False)


def user(role, branch=None):
    return CurrentUser(user_id=uuid.uuid4(), email="u@x.vn", role=role, branch_id=branch)


def pgerr(msg: str) -> asyncpg.PostgresError:
    return asyncpg.exceptions.RaiseError(msg)


@pytest.mark.parametrize(
    "msg,status",
    [
        ("INSUFFICIENT_STOCK: variant=1", 409),
        ("VOUCHER_MIN_ORDER_NOT_MET", 422),
        ("VOUCHER_NOT_FOUND", 422),
    ],
)
def test_orders_rpc_error_map(msg, status):
    with pytest.raises(HTTPException) as ei:
        ord_service._raise_rpc_error(pgerr(msg))
    assert ei.value.status_code == status


def test_orders_require_auth_dependency_present():
    app = FastAPI()
    app.include_router(ord_router, prefix="/api/v1")
    app.dependency_overrides[get_db_pool] = lambda: FakePool(FakeConn())
    r = TestClient(app, raise_server_exceptions=False).get("/api/v1/orders")
    assert r.status_code == 401  # real get_current_user rejects missing token


def test_checkout_requires_address_for_ship_and_store_for_bopis():
    c = app_for(user(UserRole.CUSTOMER), FakeConn())
    base = {"payment_method": "COD", "receiver_name": "A"}
    assert (
        c.post("/api/v1/orders/checkout", json={**base, "fulfillment": "SHIP"}).status_code == 422
    )
    assert (
        c.post("/api/v1/orders/checkout", json={**base, "fulfillment": "BOPIS"}).status_code == 422
    )


def test_checkout_empty_cart_422():
    conn = FakeConn(rows=[])  # get_cart_row -> None
    c = app_for(user(UserRole.CUSTOMER), conn)
    r = c.post(
        "/api/v1/orders/checkout",
        json={
            "fulfillment": "SHIP",
            "shipping_address": "1 A",
            "payment_method": "COD",
            "receiver_name": "A",
        },
    )
    assert r.status_code == 422 and "empty" in json.dumps(r.json()).lower()


def test_receipt_sign_verify_roundtrip_uses_same_iso():
    paid = datetime(2026, 12, 11, 22, 44, 39, 123456, tzinfo=UTC)
    sig = sign_order_receipt(
        order_code="KOMA-1",
        total_vnd=15000,
        warehouse_code="HCM-TD",
        paid_at_iso=ord_service._iso(paid),
        channel="WEB",
        secret_key="k" * 32,
    )
    assert verify_order_receipt(
        signature=sig,
        order_code="KOMA-1",
        total_vnd=15000,
        warehouse_code="HCM-TD",
        paid_at_iso=ord_service._iso(paid),
        channel="WEB",
        secret_key="k" * 32,
    )
    assert not verify_order_receipt(
        signature=sig,
        order_code="KOMA-1",
        total_vnd=16000,
        warehouse_code="HCM-TD",
        paid_at_iso=ord_service._iso(paid),
        channel="WEB",
        secret_key="k" * 32,
    )


def test_pure_helpers():
    assert ord_service.allocate_discount([100000, 200000, 300000], 100001) == [16666, 33333, 50002]
    assert ord_service.compute_shipping_fee("SHIP", 499_999) == 30_000
    assert ord_service.compute_shipping_fee("SHIP", 500_000) == 0
    assert ord_service.compute_shipping_fee("BOPIS", 1) == 0


def test_orders_unknown_rpc_error_is_reraised():
    with pytest.raises(asyncpg.PostgresError):
        ord_service._raise_rpc_error(pgerr("SOMETHING_ELSE"))