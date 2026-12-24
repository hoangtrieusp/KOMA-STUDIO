"""Contract tests for Shopee & TikTok Shop marketplace ops (/api/v1/admin/marketplace/*)."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import date
from typing import Any
from uuid import UUID, uuid4

from app.core.deps import CurrentUser, get_current_user, get_db_pool
from app.main import create_app
from fastapi.testclient import TestClient
from koma_contracts import UserRole

WAREHOUSE_ID = UUID("11111111-1111-4111-8111-111111111111")
VARIANT_ID = UUID("22222222-2222-4222-8222-222222222222")
ADMIN_USER = CurrentUser(
    user_id=UUID("99999999-9999-4999-8999-999999999999"),
    role=UserRole.SUPER_ADMIN,
    email="admin@koma.vn",
)


class _FakeConn:
    def __init__(self, state: dict[str, Any]) -> None:
        self._state = state

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[None, None]:
        yield

    async def fetch(self, query: str, *args: Any) -> list[dict[str, Any]]:
        if "GROUP BY o.channel" in query:
            return [{"channel": "SHOPEE", "total_orders": 12}]
        if "FROM public.mv_marketplace_payout_daily" in query:
            return [
                {
                    "order_date": date(2026, 12, 12),
                    "channel": "SHOPEE",
                    "gross_vnd": 5_000_000,
                    "fee_vnd": 1_000_000,
                    "tax_withheld_vnd": 75_000,
                    "net_payout_vnd": 3_925_000,
                }
            ]
        if "FROM public.product_variants pv" in query:
            return [
                {
                    "sku": "KOMA-SADIE-S",
                    "product_name": '=HYPERLINK("bad") Áo Sơ Mi',
                    "category_name": "Áo Sơ Mi",
                    "color": "Trắng",
                    "size": "S",
                    "list_price_vnd": 499_000,
                    "sale_price_vnd": 437_000,
                    "ean13": "8930000000011",
                    "available_qty": 45,
                    "image_key": "products/sadie/1",
                }
            ]
        return []

    async def fetchrow(self, query: str, *args: Any) -> dict[str, Any] | None:
        if "FROM public.warehouses" in query:
            return {"id": WAREHOUSE_ID, "code": args[0]}
        if "FROM public.product_variants" in query:
            if args[0] == "KOMA-SADIE-S":
                return {
                    "id": VARIANT_ID,
                    "sku": "KOMA-SADIE-S",
                    "sale_price": 437_000,
                    "unit_cost": 180_000,
                }
            return None
        if "INSERT INTO public.orders" in query:
            oid = uuid4()
            self._state.setdefault("inserted_orders", []).append(args[0])
            return {"id": oid}
        if "INSERT INTO public.audit_events" in query:
            return {"event_hash": "a" * 64}
        if "FROM public.audit_events" in query:
            return None
        return None

    async def fetchval(self, query: str, *args: Any) -> Any:
        if "FROM public.orders WHERE order_code" in query:
            if args[0] in self._state.get("existing_orders", set()):
                return uuid4()
            return None
        return None

    async def execute(self, query: str, *args: Any) -> str:
        if "pos_deduct_stock_atomic" in query:
            self._state["stock_deductions"] = self._state.get("stock_deductions", 0) + 1
        return "OK"


class _FakePool:
    def __init__(self, state: dict[str, Any] | None = None) -> None:
        self.state = state if state is not None else {}

    @asynccontextmanager
    async def acquire(self) -> AsyncGenerator[_FakeConn, None]:
        yield _FakeConn(self.state)


def _make_client(state: dict[str, Any] | None = None) -> tuple[TestClient, _FakePool]:
    app = create_app(enable_lifespan=False)
    pool = _FakePool(state=state)
    app.dependency_overrides[get_db_pool] = lambda: pool
    app.dependency_overrides[get_current_user] = lambda: ADMIN_USER
    return TestClient(app), pool


def test_marketplace_payouts_and_catalog_exports() -> None:
    client, _ = _make_client()

    r_pay = client.get("/api/v1/admin/marketplace/payouts?channel=SHOPEE&days=30")
    assert r_pay.status_code == 200
    body = r_pay.json()
    assert body["summaries"][0]["channel"] == "SHOPEE"
    assert body["summaries"][0]["net_payout_vnd"] == 3_925_000
    assert body["summaries"][0]["total_orders"] == 12
    assert len(body["daily_rows"]) == 1

    r_csv = client.get("/api/v1/admin/marketplace/catalog-export?channel=SHOPEE&format=csv")
    assert r_csv.status_code == 200
    text = r_csv.content.decode("utf-8-sig")
    assert "KOMA-SADIE-S" in text
    assert "'=HYPERLINK" in text  # CWE-1236 formula injection neutralized

    r_xlsx = client.get("/api/v1/admin/marketplace/catalog-export?channel=TIKTOK&format=xlsx")
    assert r_xlsx.status_code == 200
    assert r_xlsx.content[:2] == b"PK"  # Valid OOXML zip


def test_marketplace_orders_csv_import_dry_run_and_atomic_deduct() -> None:
    state: dict[str, Any] = {"existing_orders": {"SP-DUP-001"}}
    client, pool = _make_client(state=state)

    csv_payload = (
        b"order_code,sku,qty,unit_price_vnd,platform_fee_vnd,platform_tax_withheld_vnd\n"
        b"SP-NEW-001,KOMA-SADIE-S,2,437000,180000,13110\n"
        b"SP-DUP-001,KOMA-SADIE-S,1,437000,90000,6555\n"
        b"SP-BAD-002,UNKNOWN-SKU,1,437000,90000,6555\n"
    )

    # Dry run does not deduct stock
    r_dry = client.post(
        "/api/v1/admin/marketplace/orders/import",
        data={"channel": "SHOPEE", "warehouse_code": "HUB-HCM", "dry_run": "true"},
        files={"file": ("orders.csv", csv_payload, "text/csv")},
    )
    assert r_dry.status_code == 200
    d_dry = r_dry.json()
    assert d_dry["imported_orders"] == 1
    assert d_dry["skipped_duplicates"] == 1
    assert d_dry["failed_rows"] == 1
    assert pool.state.get("stock_deductions", 0) == 0

    # Real import persists order and invokes pos_deduct_stock_atomic
    r_real = client.post(
        "/api/v1/admin/marketplace/orders/import",
        data={"channel": "SHOPEE", "warehouse_code": "HUB-HCM", "dry_run": "false"},
        files={"file": ("orders.csv", csv_payload, "text/csv")},
    )
    assert r_real.status_code == 200
    d_real = r_real.json()
    assert d_real["imported_orders"] == 1
    assert d_real["total_gross_vnd"] == 874_000
    assert pool.state.get("stock_deductions") == 1
