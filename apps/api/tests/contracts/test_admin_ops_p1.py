"""Contract tests for P1 admin_ops endpoints: orders, returns, products & variants CRUD."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from app.core.config import get_settings
from app.core.deps import get_db_pool
from app.core.security import hash_password
from app.main import app
from fastapi.testclient import TestClient

from tests.contracts.fakes import FakePool

ADMIN_ID = uuid4()
WH_ID = uuid4()
ORDER_ID = uuid4()
RETURN_ID = uuid4()
CAT_ID = uuid4()
PRODUCT_ID = uuid4()
VARIANT_ID = uuid4()
PREV_HASH = "c" * 64


@pytest.fixture(autouse=True)
def _isolate_secrets(monkeypatch: pytest.MonkeyPatch) -> Any:
    monkeypatch.delenv("KOMA_OPENAPI_EXPORT", raising=False)
    monkeypatch.setenv("JWT_SECRET", "test-only-koma-studio-jwt-secret-key-32-bytes-min")
    monkeypatch.setenv("IP_HMAC_KEY", "d" * 64)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


_ip_seq = 0


@pytest.fixture
def client() -> Any:
    global _ip_seq
    _ip_seq += 1
    c = TestClient(app)
    c.headers["X-Forwarded-For"] = f"10.70.{_ip_seq}.1"
    yield c
    c.close()


def _login(
    client: TestClient,
    pool: FakePool,
    role: str = "SUPER_ADMIN",
    branch_id: Any = None,
) -> str:
    pool.user_row = {
        "id": ADMIN_ID,
        "email": f"{role.lower()}@koma.studio",
        "password_hash": hash_password("Str0ngPassword!"),
        "role": role,
        "branch_id": branch_id,
        "token_version": 1,
        "is_anonymized": False,
        "warehouse_code": "HCM-TD" if branch_id else None,
    }
    app.dependency_overrides[get_db_pool] = lambda: pool
    res = client.post(
        "/api/v1/auth/login",
        json={"email": f"{role.lower()}@koma.studio", "password": "Str0ngPassword!"},
    )
    assert res.status_code == 200
    return res.json()["access_token"]


def _audit_handler(query: str) -> Any:
    if "SELECT event_hash FROM public.audit_events" in query:
        return {"event_hash": PREV_HASH}
    if "INSERT INTO public.audit_events" in query:
        return None
    return None


def test_p1_admin_rbac_denies_customer_and_manager_product_writes(client: TestClient) -> None:
    pool = FakePool(lambda _q, _a: None)
    cust_token = _login(client, pool, role="CUSTOMER")
    try:
        hdr = {"Authorization": f"Bearer {cust_token}"}
        assert client.get("/api/v1/admin/orders", headers=hdr).status_code == 403
        assert client.get("/api/v1/admin/returns", headers=hdr).status_code == 403
        assert client.get("/api/v1/admin/products", headers=hdr).status_code == 403
        assert (
            client.patch(
                f"/api/v1/admin/orders/{ORDER_ID}/status",
                json={"status": "PACKING"},
                headers=hdr,
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()

    mgr_token = _login(client, pool, role="STORE_MANAGER", branch_id=WH_ID)
    try:
        hdr = {"Authorization": f"Bearer {mgr_token}"}
        assert (
            client.post(
                "/api/v1/admin/products",
                json={
                    "category_id": str(CAT_ID),
                    "spu_code": "SPU-NEW",
                    "slug": "spu-new",
                    "name": "Áo mới",
                },
                headers=hdr,
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/api/v1/admin/variants/{VARIANT_ID}",
                json={"sale_price_vnd": 250_000},
                headers=hdr,
            ).status_code
            == 403
        )
    finally:
        app.dependency_overrides.clear()


def test_admin_order_status_valid_transition(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.orders" in query and "FOR UPDATE" in query:
            return {
                "id": ORDER_ID,
                "order_code": "KOMA-1001",
                "warehouse_id": WH_ID,
                "status": "CONFIRMED",
                "payment_status": "PAID",
            }
        if "UPDATE public.orders" in query:
            return {
                "id": ORDER_ID,
                "order_code": "KOMA-1001",
                "status": "PACKING",
                "payment_status": "PAID",
            }
        return _audit_handler(query)

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/orders/{ORDER_ID}/status",
            json={"status": "PACKING", "note": "Đóng gói ca sáng"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["status"] == "PACKING"
        assert len(body["audit_event_hash"]) == 64
    finally:
        app.dependency_overrides.clear()


def test_admin_order_status_rejects_invalid_transition(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.orders" in query and "FOR UPDATE" in query:
            return {
                "id": ORDER_ID,
                "order_code": "KOMA-1002",
                "warehouse_id": WH_ID,
                "status": "COMPLETED",
                "payment_status": "PAID",
            }
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/orders/{ORDER_ID}/status",
            json={"status": "PACKING"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 409
    finally:
        app.dependency_overrides.clear()


def test_admin_return_review_complete_partial_refund(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.returns_exchanges" in query and "FOR UPDATE" in query:
            return {
                "id": RETURN_ID,
                "order_id": ORDER_ID,
                "branch_warehouse_id": WH_ID,
                "status": "APPROVED",
                "refund_vnd": 250_000,
                "order_status": "RETURN_REQUESTED",
                "payment_status": "PAID",
                "order_total_vnd": 500_000,
            }
        if "UPDATE public.returns_exchanges" in query or "UPDATE public.orders" in query:
            return None
        return _audit_handler(query)

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/returns/{RETURN_ID}/review",
            json={"decision": "COMPLETE", "note": "Đã nhận hàng và hoàn tiền"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["status"] == "COMPLETED"
        assert body["order_status"] == "RETURNED"
        assert body["payment_status"] == "PARTIALLY_REFUNDED"
        assert len(body["audit_event_hash"]) == 64
    finally:
        app.dependency_overrides.clear()


def test_admin_return_review_rejects_invalid_state(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.returns_exchanges" in query and "FOR UPDATE" in query:
            return {
                "id": RETURN_ID,
                "order_id": ORDER_ID,
                "branch_warehouse_id": WH_ID,
                "status": "APPROVED",
                "refund_vnd": 250_000,
                "order_status": "RETURN_REQUESTED",
                "payment_status": "PAID",
                "order_total_vnd": 500_000,
            }
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        res = client.patch(
            f"/api/v1/admin/returns/{RETURN_ID}/review",
            json={"decision": "APPROVE"},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 409
    finally:
        app.dependency_overrides.clear()


def test_admin_variant_update_enforces_price_order(client: TestClient) -> None:
    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "FROM public.product_variants" in query:
            return {
                "id": VARIANT_ID,
                "list_price": 400_000,
                "sale_price": 300_000,
                "unit_cost": 150_000,
                "is_active": True,
            }
        return None

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        # sale_price > list_price -> 422
        res = client.patch(
            f"/api/v1/admin/variants/{VARIANT_ID}",
            json={"sale_price_vnd": 450_000},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 422

        # unit_cost > sale_price -> 422
        res2 = client.patch(
            f"/api/v1/admin/variants/{VARIANT_ID}",
            json={"unit_cost_vnd": 350_000},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res2.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_admin_products_list_and_create(client: TestClient) -> None:
    now = datetime(2026, 12, 24, 9, 0, tzinfo=UTC)

    def handler(query: str, _args: tuple[Any, ...]) -> Any:
        if "SELECT p.id, p.spu_code" in query:
            return [
                {
                    "id": PRODUCT_ID,
                    "spu_code": "KM-SHIRT-01",
                    "slug": "km-shirt-01",
                    "name": "Áo sơ mi Linen",
                    "description": "Chất linen thoáng mát",
                    "category_id": CAT_ID,
                    "category_name": "Áo",
                    "image_key": "products/shirt.jpg",
                    "is_active": True,
                    "variant_count": 1,
                    "min_sale_price_vnd": 399_000,
                    "created_at": now,
                }
            ]
        if "SELECT count(*)" in query and "FROM public.products" in query:
            return 1
        if "FROM public.product_variants" in query:
            return [
                {
                    "id": VARIANT_ID,
                    "product_id": PRODUCT_ID,
                    "sku": "KM-SHIRT-01-W-M",
                    "ean13": "8931234567890",
                    "color": "Trắng",
                    "size": "M",
                    "list_price": 499_000,
                    "sale_price": 399_000,
                    "unit_cost": 180_000,
                    "is_active": True,
                }
            ]
        if "INSERT INTO public.products" in query:
            return {
                "id": PRODUCT_ID,
                "spu_code": "KM-SHIRT-02",
                "slug": "km-shirt-02",
                "name": "Áo sơ mi Cotton",
            }
        return _audit_handler(query)

    pool = FakePool(handler)
    token = _login(client, pool)
    try:
        hdr = {"Authorization": f"Bearer {token}"}
        res_list = client.get("/api/v1/admin/products", headers=hdr)
        assert res_list.status_code == 200, res_list.text
        assert res_list.json()["total"] == 1
        assert res_list.json()["items"][0]["variants"][0]["sku"] == "KM-SHIRT-01-W-M"

        res_create = client.post(
            "/api/v1/admin/products",
            json={
                "category_id": str(CAT_ID),
                "spu_code": "KM-SHIRT-02",
                "slug": "km-shirt-02",
                "name": "Áo sơ mi Cotton",
                "description": "Mềm mịn",
            },
            headers=hdr,
        )
        assert res_create.status_code == 201, res_create.text
        assert len(res_create.json()["audit_event_hash"]) == 64
    finally:
        app.dependency_overrides.clear()
