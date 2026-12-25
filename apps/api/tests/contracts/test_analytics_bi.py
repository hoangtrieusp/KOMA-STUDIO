"""Contract tests for KOMA STUDIO Analytics & BI API endpoints (/api/v1/analytics)."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

import pytest
from app.core.deps import CurrentUser, get_current_user
from app.main import create_app
from fastapi.testclient import TestClient
from koma_contracts import UserRole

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



ADMIN_TEST_USER = CurrentUser(
    user_id=UUID("99999999-9999-4999-8999-999999999999"),
    email="admin@koma.studio",
    role=UserRole.SUPER_ADMIN,
    branch_id=None,
    warehouse_code=None,
    token_version=1,
)


def _with_admin_auth(app: Any) -> Any:
    app.dependency_overrides[get_current_user] = lambda: ADMIN_TEST_USER
    return app


@pytest.fixture
def fake_pool() -> FakePool:
    return FakePool()


@pytest.fixture
def client(fake_pool: FakePool) -> TestClient:
    app = _with_admin_auth(create_app(enable_lifespan=False))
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
    app = _with_admin_auth(create_app(enable_lifespan=False))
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


# ---------------------------------------------------------------------------
# Chặng 1 — 7 Deterministic Contract & Security Invariant Test Groups
# ---------------------------------------------------------------------------


def _reject_nonfinite_json_constant(token: str) -> Any:
    raise AssertionError(f"Non-finite JSON constant forbidden in BI payload: {token}")


class _SinglePassPoPConnection(FakeConnection):
    """FakeConnection variant returning single-pass PoP, dead-stock pages, and malicious SKUs."""

    def __init__(
        self,
        query_log: list[tuple[str, tuple[Any, ...]]],
        *,
        prev_order_count: int = 0,
        zero_for_hub_pos: bool = True,
        malicious_product_name: str | None = None,
    ) -> None:
        super().__init__(query_log)
        self._prev_order_count = prev_order_count
        self._zero_for_hub_pos = zero_for_hub_pos
        self._malicious_product_name = malicious_product_name

    async def fetchrow(self, query: str, *args: Any) -> FakeRecord | None:
        sql = self._record(query, args)

        if "curr_order_count" in sql:
            channel = args[4] if len(args) > 4 else None
            wh = args[5] if len(args) > 5 else None
            if self._zero_for_hub_pos and channel == "POS" and wh == "HUB-HCM":
                return FakeRecord(
                    curr_order_count=0,
                    curr_gross_subtotal_vnd=0,
                    curr_discount_total_vnd=0,
                    curr_gross_revenue_vnd=0,
                    curr_net_revenue_vnd=0,
                    curr_cogs_vnd=0,
                    curr_fee_vnd=0,
                    curr_tax_withheld_vnd=0,
                    curr_refund_total_vnd=0,
                    prev_order_count=0,
                    prev_gross_subtotal_vnd=0,
                    prev_discount_total_vnd=0,
                    prev_gross_revenue_vnd=0,
                    prev_net_revenue_vnd=0,
                    prev_cogs_vnd=0,
                    prev_fee_vnd=0,
                    prev_tax_withheld_vnd=0,
                    prev_refund_total_vnd=0,
                )
            rev = (
                72_000_000
                if channel == "WEB"
                else (48_000_000 if channel == "SHOPEE" else 120_000_000)
            )
            fee = 6_400_000 if channel in (None, "SHOPEE") else 0
            tax = 1_200_000 if channel in (None, "SHOPEE") else 0
            return FakeRecord(
                curr_order_count=120 if channel == "WEB" else (80 if channel == "SHOPEE" else 200),
                curr_gross_subtotal_vnd=rev + 8_000_000,
                curr_discount_total_vnd=8_000_000,
                curr_gross_revenue_vnd=rev,
                curr_net_revenue_vnd=rev,
                curr_cogs_vnd=int(rev * 0.5),
                curr_fee_vnd=fee,
                curr_tax_withheld_vnd=tax,
                curr_refund_total_vnd=0,
                prev_order_count=self._prev_order_count,
                prev_gross_subtotal_vnd=0,
                prev_discount_total_vnd=0,
                prev_gross_revenue_vnd=0,
                prev_net_revenue_vnd=0,
                prev_cogs_vnd=0,
                prev_fee_vnd=0,
                prev_tax_withheld_vnd=0,
                prev_refund_total_vnd=0,
            )

        if "age_30_59d" in sql:
            return FakeRecord(
                total_dead_skus=2,
                total_dead_units=30,
                tied_capital_vnd=9_000_000,
                age_30_59d=1,
                age_60_89d=0,
                age_90_119d=1,
                age_120d_plus=0,
            )

        return await super().fetchrow(query, *args)

    async def fetch(self, query: str, *args: Any) -> list[FakeRecord]:
        sql = self._record(query, args)

        if "cancelled_orders" in sql and "group by" in sql:
            return [
                FakeRecord(
                    channel="WEB",
                    total_orders=120,
                    cancelled_orders=0,
                    returned_orders=0,
                    defective_returns=0,
                    non_defective_returns=0,
                    cogs_vnd=36_000_000,
                    refund_vnd=0,
                ),
                FakeRecord(
                    channel="SHOPEE",
                    total_orders=80,
                    cancelled_orders=0,
                    returned_orders=0,
                    defective_returns=0,
                    non_defective_returns=0,
                    cogs_vnd=24_000_000,
                    refund_vnd=0,
                ),
            ]

        if "tied_capital_vnd" in sql and "not exists" in sql:
            all_rows = [
                FakeRecord(
                    variant_id=VAR_1_ID,
                    sku="KM-DEAD-01",
                    product_name="KOMA Dead Stock Coat",
                    size="M",
                    color="Black",
                    warehouse_code="HUB-HCM",
                    available_qty=20,
                    unit_cost_vnd=300_000,
                    tied_capital_vnd=6_000_000,
                    units_sold_30d=0,
                ),
                FakeRecord(
                    variant_id=VAR_2_ID,
                    sku="KM-DEAD-02",
                    product_name="KOMA Dead Stock Vest",
                    size="L",
                    color="Olive",
                    warehouse_code="HUB-HCM",
                    available_qty=10,
                    unit_cost_vnd=300_000,
                    tied_capital_vnd=3_000_000,
                    units_sold_30d=0,
                ),
            ]
            cursor_cap = args[2] if len(args) > 2 else None
            cursor_vid = args[3] if len(args) > 3 else None
            if cursor_cap is not None and cursor_vid is not None:
                all_rows = [
                    r
                    for r in all_rows
                    if (r["tied_capital_vnd"] < cursor_cap)
                    or (r["tied_capital_vnd"] == cursor_cap and r["variant_id"] > cursor_vid)
                ]
            limit = int(args[1]) if len(args) > 1 else 15
            return all_rows[:limit]

        if "donor_warehouse_code" in sql:
            return [
                FakeRecord(
                    variant_id=VAR_1_ID,
                    sku="=CMD|' /C calc'!A0",
                    product_name=self._malicious_product_name or '+HYPERLINK("http://evil","x")',
                    size="M",
                    color="@Black",
                    donor_warehouse_code="HUB-HCM",
                    donor_available=25,
                    receiver_warehouse_code="HCM-Q1",
                    receiver_available=2,
                    suggested_transfer_qty=8,
                ),
            ]

        if "from public.mv_sku_velocity_7d" in sql and self._malicious_product_name:
            rows = await super().fetch(query, *args)
            rows[0]["product_name"] = self._malicious_product_name
            return rows

        return await super().fetch(query, *args)


class _SinglePassPool:
    def __init__(self, **kwargs: Any) -> None:
        self.query_log: list[tuple[str, tuple[Any, ...]]] = []
        self._kwargs = kwargs

    @asynccontextmanager
    async def acquire(self) -> AsyncGenerator[_SinglePassPoPConnection, None]:
        yield _SinglePassPoPConnection(self.query_log, **self._kwargs)


def test_invariant_1_channel_reconciliation_and_cm1_labeling() -> None:
    """Group 1: Channel sum reconciles within <=1 VND and CM1/OPEX metadata is explicit."""
    from app.modules.analytics_bi.service import clear_analytics_cache

    clear_analytics_cache()
    app = _with_admin_auth(create_app(enable_lifespan=False))
    app.state.pool = _SinglePassPool(prev_order_count=0)
    tc = TestClient(app)

    res = tc.get(
        "/api/v1/analytics/overview",
        params={"start_date": "2026-12-01", "end_date": "2026-12-19"},
    )
    assert res.status_code == 200
    data = res.json()
    kpis = data["kpis"]
    ch_sum = sum(c["gross_revenue_vnd"] for c in data["channel_breakdown"])
    assert abs(ch_sum - kpis["gross_revenue_vnd"]) <= 1
    assert kpis["cm1_vnd"] == kpis["net_payout_vnd"] - kpis["cogs_vnd"]
    ch_cm1_sum = sum(c["cm1_vnd"] for c in data["channel_breakdown"])
    assert abs(ch_cm1_sum - kpis["cm1_vnd"]) <= 1
    assert kpis["opex_basis"] == "MISSING"
    assert kpis["reported_cm2_is_cm1"] is True
    assert data["rounding_meta"]["max_reconciliation_delta_vnd"] == 1


def test_invariant_2_hub_hcm_pos_is_strictly_zero() -> None:
    """Group 2: HUB-HCM warehouse has zero POS orders with no division-by-zero."""
    from app.modules.analytics_bi.service import clear_analytics_cache

    clear_analytics_cache()
    app = _with_admin_auth(create_app(enable_lifespan=False))
    app.state.pool = _SinglePassPool(zero_for_hub_pos=True)
    tc = TestClient(app)

    res = tc.get(
        "/api/v1/analytics/overview",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-19",
            "channel": "POS",
            "warehouse_code": "HUB-HCM",
        },
    )
    assert res.status_code == 200
    kpis = res.json()["kpis"]
    assert kpis["order_count"] == 0
    assert kpis["gross_revenue_vnd"] == 0
    assert kpis["aov_vnd"] == 0


def test_invariant_3_pop_zero_baseline_has_no_nan_or_infinity() -> None:
    """Group 3: PoP with previous==0 emits null deltas and zero NaN/Infinity tokens."""
    import json

    from app.modules.analytics_bi.service import clear_analytics_cache

    clear_analytics_cache()
    app = _with_admin_auth(create_app(enable_lifespan=False))
    app.state.pool = _SinglePassPool(prev_order_count=0)
    tc = TestClient(app)

    res = tc.get(
        "/api/v1/analytics/overview",
        params={"start_date": "2026-12-01", "end_date": "2026-12-19"},
    )
    assert res.status_code == 200
    parsed = json.loads(res.text, parse_constant=_reject_nonfinite_json_constant)
    assert parsed["previous_kpis"] is None
    assert parsed["deltas"] is None


def test_invariant_4_filter_cross_product_and_cache_isolation() -> None:
    """Group 4: Bounded LRU/TTL cache isolates filter combinations and coalesces repeats."""
    from app.modules.analytics_bi.service import (
        clear_analytics_cache,
        get_analytics_cache_stats,
    )

    clear_analytics_cache()
    pool = _SinglePassPool(prev_order_count=0)
    app = _with_admin_auth(create_app(enable_lifespan=False))
    app.state.pool = pool
    tc = TestClient(app)

    r_web_1 = tc.get(
        "/api/v1/analytics/overview",
        params={"start_date": "2026-12-01", "end_date": "2026-12-19", "channel": "WEB"},
    )
    queries_after_web_1 = len(pool.query_log)
    r_web_2 = tc.get(
        "/api/v1/analytics/overview",
        params={"start_date": "2026-12-01", "end_date": "2026-12-19", "channel": "web"},
    )
    assert len(pool.query_log) == queries_after_web_1
    assert r_web_1.json()["kpis"]["gross_revenue_vnd"] == 72_000_000
    assert r_web_2.json()["kpis"]["gross_revenue_vnd"] == 72_000_000

    r_shopee = tc.get(
        "/api/v1/analytics/overview",
        params={"start_date": "2026-12-01", "end_date": "2026-12-19", "channel": "SHOPEE"},
    )
    assert r_shopee.json()["kpis"]["gross_revenue_vnd"] == 48_000_000
    assert r_shopee.json()["channel"] == "SHOPEE"
    stats = get_analytics_cache_stats()
    assert stats["hits"] >= 1
    assert stats["entries"] == 2
    assert stats["entries"] <= stats["max_entries"]


def test_invariant_5_csv_formula_neutralization_and_security_headers() -> None:
    """Group 5: CWE-1236 formula cells are neutralized and CSV headers enforce nosniff/no-store."""
    from app.core.config import get_settings
    from app.modules.analytics_bi.service import clear_analytics_cache, sanitize_csv_cell

    for payload in ("=CMD|' /C calc'!A0", "+1+1", "-2+3", "@SUM(1,1)", "\t=1+1", "  =HYPERLINK()"):
        assert sanitize_csv_cell(payload).startswith("'")

    clear_analytics_cache()
    app = _with_admin_auth(create_app(enable_lifespan=False))
    app.state.pool = _SinglePassPool(malicious_product_name='=HYPERLINK("http://evil","Click")')
    tc = TestClient(app)
    secret = get_settings().admin_secret.get_secret_value()

    res_po = tc.get(
        "/api/v1/analytics/export/po.csv",
        headers={"X-Admin-Secret": secret},
    )
    assert res_po.status_code == 200
    assert res_po.headers["content-type"].startswith("text/csv")
    assert res_po.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in res_po.headers["cache-control"]
    assert "attachment;" in res_po.headers["content-disposition"]
    assert res_po.content.startswith(b"\xef\xbb\xbf")
    assert "'=HYPERLINK(" in res_po.text

    res_tr = tc.get(
        "/api/v1/analytics/export/transfers.csv",
        params={"bom": "false"},
        headers={"X-Admin-Secret": secret},
    )
    assert res_tr.status_code == 200
    assert not res_tr.content.startswith(b"\xef\xbb\xbf")
    assert "'=CMD|" in res_tr.text
    assert "'@Black" in res_tr.text


def test_invariant_6_merchandising_payload_bound_and_cursor_pagination() -> None:
    """Group 6: /merchandising stays <=250KB, returns aging buckets, and paginates via keyset."""
    from app.modules.analytics_bi.service import clear_analytics_cache

    clear_analytics_cache()
    app = _with_admin_auth(create_app(enable_lifespan=False))
    app.state.pool = _SinglePassPool()
    tc = TestClient(app)

    p1 = tc.get("/api/v1/analytics/merchandising", params={"limit": 1})
    assert p1.status_code == 200
    assert len(p1.content) <= 250_000
    d1 = p1.json()["dead_stock"]
    assert d1["has_more"] is True
    assert d1["next_cursor"] is not None
    assert d1["aging_buckets"] == {
        "30_59d": 1,
        "60_89d": 0,
        "90_119d": 1,
        "120d_plus": 0,
    }
    assert len(d1["items"]) == 1
    assert d1["items"][0]["sku"] == "KM-DEAD-01"

    p2 = tc.get(
        "/api/v1/analytics/merchandising",
        params={"limit": 1, "cursor": d1["next_cursor"]},
    )
    assert p2.status_code == 200
    d2 = p2.json()["dead_stock"]
    assert d2["has_more"] is False
    assert d2["next_cursor"] is None
    assert len(d2["items"]) == 1
    assert d2["items"][0]["sku"] == "KM-DEAD-02"


def test_invariant_7_fail_closed_authz_and_rfc9457_problem_details() -> None:
    """Group 7: Fail-closed 401 on CSV exports and RFC 9457 problem+json on bad params."""
    app = _with_admin_auth(create_app(enable_lifespan=False))
    app.state.pool = _SinglePassPool()
    tc = TestClient(app)

    # Fail-closed CSV export without X-Admin-Secret
    assert tc.get("/api/v1/analytics/export/po.csv").status_code == 401
    assert (
        tc.get(
            "/api/v1/analytics/export/transfers.csv",
            headers={"X-Admin-Secret": "wrong-secret"},
        ).status_code
        == 401
    )

    # RFC 9457 problem+json on invalid channel, warehouse, date span > 366d, and bad cursor
    bad_requests = [
        ("/api/v1/analytics/overview", {"channel": "LAZADA"}),
        ("/api/v1/analytics/overview", {"warehouse_code": "INVALID-WH"}),
        (
            "/api/v1/analytics/overview",
            {"start_date": "2024-01-01", "end_date": "2026-12-19"},
        ),
        ("/api/v1/analytics/merchandising", {"cursor": "!!!not-a-valid-cursor!!!"}),
    ]
    for path, params in bad_requests:
        res = tc.get(path, params=params)
        assert res.status_code == 400, f"Expected 400 for {path} {params}, got {res.status_code}"
        assert res.headers["content-type"].startswith("application/problem+json")
        body = res.json()
        for key in ("type", "title", "status", "detail", "instance", "request_id"):
            assert key in body, f"Missing RFC 9457 key {key} in {body}"
        assert body["status"] == 400


def test_analytics_bi_endpoints_reject_unauthenticated_and_customer(
    fake_pool: FakePool,
) -> None:
    """All 6 BI read endpoints must fail-closed (401 unauth, 403 CUSTOMER)."""
    bi_paths = [
        "/api/v1/analytics/overview",
        "/api/v1/analytics/funnel",
        "/api/v1/analytics/forecast",
        "/api/v1/analytics/security-health",
        "/api/v1/analytics/voc-qc",
        "/api/v1/analytics/merchandising",
    ]

    app_unauth = create_app(enable_lifespan=False)
    app_unauth.state.pool = fake_pool
    tc_unauth = TestClient(app_unauth)
    for path in bi_paths:
        res = tc_unauth.get(path)
        assert res.status_code == 401, f"{path} expected 401 unauth, got {res.status_code}"

    customer = CurrentUser(
        user_id=UUID("88888888-8888-4888-8888-888888888888"),
        email="customer@koma.studio",
        role=UserRole.CUSTOMER,
        branch_id=None,
        warehouse_code=None,
        token_version=1,
    )
    app_customer = create_app(enable_lifespan=False)
    app_customer.state.pool = fake_pool
    app_customer.dependency_overrides[get_current_user] = lambda: customer
    tc_customer = TestClient(app_customer)
    for path in bi_paths:
        res = tc_customer.get(path)
        assert res.status_code == 403, f"{path} expected 403 CUSTOMER, got {res.status_code}"


def test_analytics_overview_locks_store_manager_to_assigned_warehouse(
    fake_pool: FakePool,
) -> None:
    """STORE_MANAGER cannot override warehouse_code to query another branch."""
    manager = CurrentUser(
        user_id=UUID("77777777-7777-4777-8777-777777777777"),
        email="manager@koma.studio",
        role=UserRole.STORE_MANAGER,
        branch_id=WH_HCM_ID,
        warehouse_code="HCM-Q1",
        token_version=1,
    )
    app = create_app(enable_lifespan=False)
    app.state.pool = fake_pool
    app.dependency_overrides[get_current_user] = lambda: manager
    tc = TestClient(app)

    res = tc.get(
        "/api/v1/analytics/overview",
        params={"warehouse_code": "HN-HK"},
    )
    assert res.status_code == 200
    assert res.json()["warehouse_code"] == "HCM-Q1"
