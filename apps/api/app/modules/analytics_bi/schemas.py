"""Pydantic v2 response schemas for KOMA STUDIO Analytics & BI API."""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel, ConfigDict, Field


class ModulePingResponse(BaseModel):
    module: str
    status: str = "skeleton_ready"
    sample_price_vnd: VndAmount = 15000


class OverviewKPIs(BaseModel):
    model_config = ConfigDict(extra="forbid")

    gross_revenue_vnd: int
    net_revenue_vnd: int
    cogs_vnd: int
    gross_margin_vnd: int
    gross_margin_pct: float
    marketplace_fee_vnd: int
    tax_withheld_vnd: int
    order_count: int
    aov_vnd: int


class DailyRevenuePoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revenue_date: date
    order_count: int
    gross_subtotal_vnd: int
    discount_total_vnd: int
    gross_revenue_vnd: int


class ChannelBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    channel: str
    order_count: int
    gross_subtotal_vnd: int
    discount_total_vnd: int
    gross_revenue_vnd: int
    fee_vnd: int
    tax_withheld_vnd: int
    net_payout_vnd: int


class BranchBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    warehouse_id: UUID
    warehouse_code: str
    warehouse_name: str
    net_revenue_vnd: int
    cogs_vnd: int
    gross_margin_vnd: int
    margin_pct: float


class CohortSeriesPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cohort_month: date
    customer_count: int
    cohort_ltv_vnd: int


class OverviewResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start_date: date | None = None
    end_date: date | None = None
    channel: str | None = None
    warehouse_code: str | None = None
    kpis: OverviewKPIs
    daily_series: list[DailyRevenuePoint]
    channel_breakdown: list[ChannelBreakdownItem]
    branch_breakdown: list[BranchBreakdownItem]
    cohort_series: list[CohortSeriesPoint]


class FunnelTotals(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page_views: int
    product_views: int
    add_to_carts: int
    begin_checkouts: int
    purchases: int


class FunnelConversionRates(BaseModel):
    model_config = ConfigDict(extra="forbid")

    view_to_product_pct: float
    product_to_cart_pct: float
    cart_to_checkout_pct: float
    checkout_to_purchase_pct: float
    overall_conversion_pct: float


class UtmBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    utm_source: str
    page_views: int
    product_views: int
    add_to_carts: int
    begin_checkouts: int
    purchases: int
    conversion_rate_pct: float


class DailyFunnelPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_date: date
    page_views: int
    product_views: int
    add_to_carts: int
    begin_checkouts: int
    purchases: int


class AffiliatePartnerItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    code: str
    display_name: str
    commission_rate_bps: int
    status: str
    orders_count: int = 0
    revenue_vnd: int = 0
    commission_vnd: int = 0


class FunnelResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start_date: date | None = None
    end_date: date | None = None
    utm_source: str | None = None
    totals: FunnelTotals
    conversion_rates: FunnelConversionRates
    utm_breakdown: list[UtmBreakdownItem]
    daily_funnel: list[DailyFunnelPoint]
    affiliate_partners: list[AffiliatePartnerItem]


class WarehouseHealthItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    warehouse_id: UUID
    warehouse_code: str
    warehouse_name: str
    total_skus: int
    stockout_skus: int
    low_stock_skus: int
    inventory_value_vnd: int
    latitude: float | None = None
    longitude: float | None = None
    address: str | None = None


class SkuForecastItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    variant_id: UUID
    product_id: UUID | None = None
    sku: str
    product_name: str
    product_slug: str
    size: str | None = None
    color: str | None = None
    warehouse_id: UUID
    warehouse_code: str
    warehouse_name: str
    units_sold_7d: int
    net_sales_7d_vnd: int
    forecast_28d_q10: int
    forecast_28d_q50: int
    forecast_28d_q90: int
    available_qty: int = 0
    days_of_cover: float | None = None
    suggested_reorder_qty: int = 0
    stock_status: str = "HEALTHY"


class ForecastResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    warehouse_code: str | None = None
    limit: int
    warehouse_health: list[WarehouseHealthItem]
    top_sku_forecasts: list[SkuForecastItem]


class AnomalyAlertItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    short_id: str | None = None
    entity_type: str
    entity_id: UUID | None = None
    order_code: str | None = None
    order_total_vnd: int | None = None
    order_channel: str | None = None
    warehouse_id: UUID | None = None
    warehouse_code: str | None = None
    warehouse_name: str | None = None
    anomaly_type: str
    severity: str
    score: float
    status: str
    model_version: str | None = None
    scored_at: datetime
    explanation_json: dict[str, object] = Field(default_factory=dict)


class SecurityHealthResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    open_alerts_count: int
    severity_counts: dict[str, int]
    alerts: list[AnomalyAlertItem]
    order_cancel_rate_pct: float
    order_return_rate_pct: float
    payment_failure_rate_pct: float
    audit_events_count: int
    audit_chain_intact: bool
    runtime_rss_mb: float
    runtime_cgroup_mb: float
    rss_limit_mb: int = 380


class AspectScorecardItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    aspect_key: str
    n_active: int
    n_pos: int
    n_neu: int
    n_neg: int
    pos_pct: float
    neu_pct: float
    neg_pct: float
    flagged_products_count: int = 0


class QcProductAlertItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    spu_code: str | None = None
    product_name: str
    aspect_key: str
    n_active: int
    n_neg: int
    eb_neg_rate: float
    qc_alert_level: str
    sample_comments: list[str] = Field(default_factory=list)


class VocQcSummaryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analyzed_reviews: int
    total_reviews: int
    total_qc_rows: int
    flagged_qc_rows: int
    aspect_scorecard: list[AspectScorecardItem]
    qc_alerts: list[QcProductAlertItem]
