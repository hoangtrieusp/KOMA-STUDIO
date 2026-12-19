"""Contract tests for KOMA STUDIO Analytics & BI API endpoints (/api/v1/analytics)."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

import pytest
from app.main import create_app
from fastapi.testclient import TestClient

WH_HCM_ID = UUID("11111111-1111-4111-8111-111111111111")
WH_HN_ID = UUID("22222222-2222-4222-8222-222222222222")
VAR_1_ID = UUID("33333333-3333-4333-8333-333333333333")
VAR_2_ID = UUID("44444444-4444-4444-8444-444444444444")
AFF_1_ID = UUID("55555555-5555-4555-8555-555555555555")
ALERT_1_ID = UUID("66666666-6666-4666-8666-666666666666")
ALERT_2_ID = UUID("77777777-7777-4777-8777-777777777777")


def _is_strict_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _assert_all_vnd_fields_are_strict_int(payload: Any, path: str = "root") -> int:
    checked = 0
    if isinstance(payload, dict):
        for key, value in payload.items():
            current_path = f"{path}.{key}"
            if isinstance(key, str) and key.endswith("_vnd"):
                assert _is_strict_int(value), (
                    f"{current_path} must be strict int, got {type(value).__name__}: {value!r}"
                )
                checked += 1
            checked += _assert_all_vnd_fields_are_strict_int(value, current_path)
    elif isinstance(payload, list):
        for idx, item in enumerate(payload):
            checked += _assert_all_vnd_fields_are_strict_int(item, f"{path}[{idx}]")
    return checked


class FakeRecord(dict[str, Any]):
    def __getitem__(self, key: str) -> Any:
        return super().__getitem__(key)


class FakeConnection:
    def __init__(self, query_log: list[tuple[str, tuple[Any, ...]]]) -> None:
        self._query_log = query_log

    def _record(self, query: str, args: tuple[Any, ...]) -> str:
        self._query_log.append((query, args))
        return query.lower()

    async def fetchrow(self, query: str, *args: Any) -> FakeRecord | None:
        sql = self._record(query, args)

        if "from public.mv_daily_channel_revenue" in sql:
            return FakeRecord(
                order_count=200,
                gross_subtotal_vnd=135_000_000,
                discount_total_vnd=15_000_000,
                gross_revenue_vnd=120_000_000,
            )

        if "from public.mv_branch_margin_daily" in sql:
            return FakeRecord(
                net_revenue_vnd=100_000_000,
                cogs_vnd=60_000_000,
            )

        if "from public.mv_marketplace_payout_daily" in sql:
            return FakeRecord(
                gross_vnd=80_000_000,
                fee_vnd=6_400_000,
                tax_withheld_vnd=1_200_000,
                net_payout_vnd=72_400_000,
            )

        if "from public.mv_conversion_funnel_daily" in sql:
            return FakeRecord(
                page_views=10_000,
                product_views=6_000,
                add_to_carts=2_000,
                begin_checkouts=800,
                purchases=400,
            )

        if "total_dead_skus" in sql:
            return FakeRecord(
                total_dead_skus=12,
                total_dead_units=180,
                tied_capital_vnd=42_500_000,
            )

        if "from public.orders" in sql:
            return FakeRecord(
                total_orders=500,
                cancelled_orders=25,
                returned_orders=15,
            )

        if "from public.payment_attempts" in sql:
            return FakeRecord(
                total_attempts=400,
                failed_attempts=12,
            )

        if "from public.audit_events" in sql:
            return FakeRecord(
                total_events=1143,
                chain_intact=True,
            )

        return None

    async def fetch(self, query: str, *args: Any) -> list[FakeRecord]:
        sql = self._record(query, args)

        if "full outer join payout" in sql:
            return [
                FakeRecord(
                    channel="WEB",
                    order_count=120,
                    gross_subtotal_vnd=80_000_000,
                    discount_total_vnd=8_000_000,
                    gross_revenue_vnd=72_000_000,
                    fee_vnd=0,
                    tax_withheld_vnd=0,
                    net_payout_vnd=72_000_000,
                ),
                FakeRecord(
                    channel="SHOPEE",
                    order_count=80,
                    gross_subtotal_vnd=55_000_000,
                    discount_total_vnd=7_000_000,
                    gross_revenue_vnd=48_000_000,
                    fee_vnd=6_400_000,
                    tax_withheld_vnd=1_200_000,
                    net_payout_vnd=40_400_000,
                ),
            ]

        if "group by revenue_date" in sql:
            return [
                FakeRecord(
                    revenue_date=date(2026, 12, 18),
                    order_count=95,
                    gross_subtotal_vnd=65_000_000,
                    discount_total_vnd=7_000_000,
                    gross_revenue_vnd=58_000_000,
                ),
                FakeRecord(
                    revenue_date=date(2026, 12, 19),
                    order_count=105,
                    gross_subtotal_vnd=70_000_000,
                    discount_total_vnd=8_000_000,
                    gross_revenue_vnd=62_000_000,
                ),
            ]

        if "from public.mv_branch_margin_daily" in sql:
            return [
                FakeRecord(
                    warehouse_id=WH_HCM_ID,
                    warehouse_code="HCM-Q1",
                    warehouse_name="KOMA Flagship Q1",
                    net_revenue_vnd=65_000_000,
                    cogs_vnd=38_000_000,
                ),
                FakeRecord(
                    warehouse_id=WH_HN_ID,
                    warehouse_code="HN-CG",
                    warehouse_name="KOMA Cau Giay",
                    net_revenue_vnd=35_000_000,
                    cogs_vnd=22_000_000,
                ),
            ]

        if "from public.mv_customer_cohort_monthly" in sql:
            return [
                FakeRecord(
                    cohort_month=date(2026, 11, 1),
                    customer_count=420,
                    cohort_ltv_vnd=185_000_000,
                ),
            ]

        if "group by coalesce(utm_source" in sql:
            return [
                FakeRecord(
                    utm_source="google",
                    page_views=4_000,
                    product_views=2_500,
                    add_to_carts=900,
                    begin_checkouts=380,
                    purchases=180,
                ),
                FakeRecord(
                    utm_source="tiktok",
                    page_views=6_000,
                    product_views=3_500,
                    add_to_carts=1_100,
                    begin_checkouts=420,
                    purchases=220,
                ),
            ]

        if "group by event_date" in sql:
            return [
                FakeRecord(
                    event_date=date(2026, 12, 19),
                    page_views=10_000,
                    product_views=6_000,
                    add_to_carts=2_000,
                    begin_checkouts=800,
                    purchases=400,
                ),
            ]

        if "from public.affiliate_partners" in sql:
            return [
                FakeRecord(
                    id=AFF_1_ID,
                    code="KOMA-KOL-01",
                    display_name="Minh Anh Studio",
                    commission_rate_bps=800,
                    status="active",
                ),
            ]

        if "from public.mv_inventory_health_daily" in sql:
            return [
                FakeRecord(
                    warehouse_id=WH_HCM_ID,
                    warehouse_code="HCM-Q1",
                    warehouse_name="KOMA Flagship Q1",
                    total_skus=420,
                    stockout_skus=4,
                    low_stock_skus=18,
                    inventory_value_vnd=620_000_000,
                    latitude=10.7769,
                    longitude=106.7009,
                    address="Nguyen Trai, Q1, TP.HCM",
                ),
            ]

        if "from public.mv_sku_velocity_7d" in sql:
            return [
                FakeRecord(
                    variant_id=VAR_1_ID,
                    sku="KM-TSHIRT-BLK-M",
                    product_name="KOMA Heavyweight Tee",
                    product_slug="koma-heavyweight-tee",
                    size="M",
                    color="Black",
                    warehouse_id=WH_HCM_ID,
                    warehouse_code="HCM-Q1",
                    warehouse_name="KOMA Flagship Q1",
                    units_sold_7d=32,
                    net_sales_7d_vnd=12_800_000,
                ),
                FakeRecord(
                    variant_id=VAR_2_ID,
                    sku="KM-HOODIE-GRY-L",
                    product_name="KOMA Boxy Hoodie",
                    product_slug="koma-boxy-hoodie",
                    size="L",
                    color="Grey",
                    warehouse_id=WH_HCM_ID,
                    warehouse_code="HCM-Q1",
                    warehouse_name="KOMA Flagship Q1",
                    units_sold_7d=15,
                    net_sales_7d_vnd=11_250_000,
                ),
            ]

        if "group by upper(severity)" in sql:
            return [
                FakeRecord(severity="HIGH", count=1),
                FakeRecord(severity="MEDIUM", count=1),
            ]

        if "from public.anomaly_alerts a" in sql:
            return [
                FakeRecord(
                    id=ALERT_1_ID,
                    entity_type="order",
                    entity_id=VAR_1_ID,
                    warehouse_id=WH_HCM_ID,
                    warehouse_code="HCM-Q1",
                    warehouse_name="KOMA Flagship Q1",
                    anomaly_type="cod_refusal_ring",
                    severity="HIGH",
                    score=0.92,
                    status="open",
                    model_version="m4-v1.0.0",
                    scored_at=datetime(2026, 12, 19, 10, 30, tzinfo=UTC),
                    explanation_json={
                        "reason_vi": "Cum IP/dia chi co ty le bom hang COD bat thuong",
                        "top_features": ["ip_30d_cod_cancel_rate", "address_cluster_size"],
                    },
                ),
                FakeRecord(
                    id=ALERT_2_ID,
                    entity_type="order",
                    entity_id=VAR_2_ID,
                    warehouse_id=WH_HN_ID,
                    warehouse_code="HN-CG",
                    warehouse_name="KOMA Cau Giay",
                    anomaly_type="voucher_abuse",
                    severity="MEDIUM",
                    score=0.74,
                    status="open",
                    model_version="m4-v1.0.0",
                    scored_at=datetime(2026, 12, 19, 11, 0, tzinfo=UTC),
                    explanation_json={
                        "reason_vi": "Tach nhieu don dung cung ma giam gia trong 15 phut",
                        "top_features": ["user_15m_order_burst", "voucher_reuse_cnt"],
                    },
                ),
            ]

        return []

    async def fetchval(self, query: str, *args: Any) -> Any:
        sql = self._record(query, args)
        if "from public.anomaly_alerts" in sql:
            return 2
        return 0


class FakePool:
    def __init__(self) -> None:
        self.query_log: list[tuple[str, tuple[Any, ...]]] = []

    @asynccontextmanager
    async def acquire(self) -> AsyncGenerator[FakeConnection, None]:
        yield FakeConnection(self.query_log)


@pytest.fixture
def fake_pool() -> FakePool:
    return FakePool()


@pytest.fixture
def client(fake_pool: FakePool) -> TestClient:
    app = create_app(enable_lifespan=False)
    app.state.pool = fake_pool
    return TestClient(app)


def test_analytics_ping_returns_200(client: TestClient) -> None:
    response = client.get("/api/v1/analytics/ping")
    assert response.status_code == 200
    body = response.json()
    assert body["module"] == "analytics_bi"
    assert _is_strict_int(body["sample_price_vnd"])


def test_overview_returns_strict_int_vnd_and_accurate_metrics(
    client: TestClient,
    fake_pool: FakePool,
) -> None:
    params = {
        "start_date": "2026-12-01",
        "end_date": "2026-12-19",
        "channel": "web",
        "warehouse_code": "hcm-q1",
    }
    response = client.get("/api/v1/analytics/overview", params=params)
    assert response.status_code == 200
    data = response.json()

    checked_vnd = _assert_all_vnd_fields_are_strict_int(data)
    assert checked_vnd >= 10

    kpis = data["kpis"]
    assert kpis["gross_margin_vnd"] == kpis["net_revenue_vnd"] - kpis["cogs_vnd"]
    assert kpis["aov_vnd"] == kpis["gross_revenue_vnd"] // kpis["order_count"]
    assert data["channel"] == "WEB"
    assert data["warehouse_code"] == "HCM-Q1"

    flattened_args = [arg for _, args in fake_pool.query_log for arg in args]
    assert date(2026, 12, 1) in flattened_args
    assert date(2026, 12, 19) in flattened_args
    assert "WEB" in flattened_args
    assert "HCM-Q1" in flattened_args


def test_overview_rejects_inverted_date_range(client: TestClient) -> None:
    response = client.get(
        "/api/v1/analytics/overview",
        params={"start_date": "2026-12-20", "end_date": "2026-12-01"},
    )
    assert response.status_code == 400
    body = response.json()
    assert body["code"] == "VALIDATION_ERROR"


def test_funnel_returns_five_steps_and_breakdowns(
    client: TestClient,
    fake_pool: FakePool,
) -> None:
    response = client.get(
        "/api/v1/analytics/funnel",
        params={"start_date": "2026-12-01", "end_date": "2026-12-19", "utm_source": "google"},
    )
    assert response.status_code == 200
    data = response.json()

    totals = data["totals"]
    for key in ("page_views", "product_views", "add_to_carts", "begin_checkouts", "purchases"):
        assert _is_strict_int(totals[key]) and totals[key] >= 0

    rates = data["conversion_rates"]
    for pct in rates.values():
        assert 0.0 <= float(pct) <= 100.0

    assert len(data["utm_breakdown"]) == 2
    assert len(data["affiliate_partners"]) == 1

    flattened_args = [arg for _, args in fake_pool.query_log for arg in args]
    assert "google" in flattened_args


def test_forecast_returns_warehouse_health_and_ordered_quantiles(
    client: TestClient,
    fake_pool: FakePool,
) -> None:
    response = client.get(
        "/api/v1/analytics/forecast",
        params={"warehouse_code": "HCM-Q1", "limit": 10},
    )
    assert response.status_code == 200
    data = response.json()

    assert _assert_all_vnd_fields_are_strict_int(data) >= 2
    assert len(data["warehouse_health"]) == 1
    assert len(data["top_sku_forecasts"]) == 2

    for item in data["top_sku_forecasts"]:
        q10 = item["forecast_28d_q10"]
        q50 = item["forecast_28d_q50"]
        q90 = item["forecast_28d_q90"]
        assert _is_strict_int(q10) and _is_strict_int(q50) and _is_strict_int(q90)
        assert q10 <= q50 <= q90

    flattened_args = [arg for _, args in fake_pool.query_log for arg in args]
    assert "HCM-Q1" in flattened_args
    assert 10 in flattened_args


def test_security_health_returns_alerts_chain_and_rss_limit(client: TestClient) -> None:
    response = client.get("/api/v1/analytics/security-health", params={"limit": 5})
    assert response.status_code == 200
    data = response.json()

    assert data["open_alerts_count"] == 2
    assert data["severity_counts"] == {"HIGH": 1, "MEDIUM": 1}
    assert len(data["alerts"]) == 2
    assert data["audit_events_count"] == 1143
    assert data["audit_chain_intact"] is True
    assert data["rss_limit_mb"] == 380
    assert 0.0 <= data["order_cancel_rate_pct"] <= 100.0
    assert 0.0 <= data["order_return_rate_pct"] <= 100.0
    assert 0.0 <= data["payment_failure_rate_pct"] <= 100.0


def test_overview_returns_503_when_pool_is_none() -> None:
    app = create_app(enable_lifespan=False)
    app.state.pool = None
    test_client = TestClient(app)

    response = test_client.get("/api/v1/analytics/overview")
    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "SERVICE_UNAVAILABLE"



def test_merchandising_returns_strict_int_vnd_and_structures(
    client: TestClient,
    fake_pool: FakePool,
) -> None:
    response = client.get(
        "/api/v1/analytics/merchandising",
        params={"warehouse_code": "hcm-q1", "limit": 8},
    )
    assert response.status_code == 200
    data = response.json()

    assert data["warehouse_code"] == "HCM-Q1"
    assert isinstance(data["broken_size_runs"], list)
    assert isinstance(data["transfer_opportunities"], list)
    assert _is_strict_int(data["dead_stock"]["tied_capital_vnd"])
    _assert_all_vnd_fields_are_strict_int(data)

    flattened_args = [arg for _, args in fake_pool.query_log for arg in args]
    assert "HCM-Q1" in flattened_args
    assert 8 in flattened_args
