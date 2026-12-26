"""Pydantic v2 response schemas for KOMA STUDIO Analytics & BI API."""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from koma_contracts import VndAmount
from pydantic import BaseModel, ConfigDict, Field


class ModulePingResponse(BaseModel):
    module: str
    status: str = "operational"
    sample_price_vnd: VndAmount = 15000


class RoundingMeta(BaseModel):
    model_config = ConfigDict(extra="forbid")

    currency: str = "VND"
    unit: str = "integer_vnd"
    policy: str = "HALF_EVEN_INTEGER_VND"
    max_reconciliation_delta_vnd: int = 1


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
    # P0/P1 Commercial Waterfall & Contribution Margin additions (defaulted for compatibility)
    gross_subtotal_vnd: int = 0
    discount_total_vnd: int = 0
    refund_total_vnd: int = 0
    net_payout_vnd: int = 0
    cm1_vnd: int = 0
    cm1_margin_pct: float = 0.0
    cm2_vnd: int = 0
    cm2_margin_pct: float = 0.0
    opex_basis: str = "MISSING"
    reported_cm2_is_cm1: bool = True
    shipping_and_other_delta_vnd: int = 0
    cancel_rate_pct: float = 0.0
    return_rate_pct: float = 0.0


class OverviewDeltas(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prev_start_date: date | None = None
    prev_end_date: date | None = None
    net_revenue_pct: float | None = None
    net_payout_pct: float | None = None
    order_count_pct: float | None = None
    aov_pct: float | None = None
    gross_margin_pp: float | None = None
    cm2_margin_pp: float | None = None
    cancel_return_rate_pp: float | None = None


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
    cogs_vnd: int = 0
    cm1_vnd: int = 0
    cm1_margin_pct: float = 0.0
    cm2_vnd: int = 0
    cm2_margin_pct: float = 0.0
    aov_vnd: int = 0
    cancel_rate_pct: float = 0.0
    return_rate_pct: float = 0.0
    refund_vnd: int = 0


class BranchBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    warehouse_id: UUID
    warehouse_code: str
    warehouse_name: str
    is_hub: bool = False
    net_revenue_vnd: int
    cogs_vnd: int
    gross_margin_vnd: int
    margin_pct: float


class CohortSeriesPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cohort_month: date
    customer_count: int
    cohort_ltv_vnd: int


class TopProductItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    spu_code: str | None = None
    product_name: str
    category_name: str | None = None
    units_sold: int
    net_revenue_vnd: int
    cogs_vnd: int
    gross_margin_vnd: int
    gross_margin_pct: float
    total_sizes: int = 0
    low_or_oos_sizes: int = 0
    available_total: int = 0


class CustomerMixSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    new_orders: int
    returning_orders: int
    guest_orders: int = 0
    new_customers: int
    returning_customers: int
    new_revenue_vnd: int
    returning_revenue_vnd: int
    guest_revenue_vnd: int = 0
    returning_revenue_share_pct: float
    repeat_customer_rate_pct: float


class ChannelReturnBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    channel: str
    total_orders: int
    cancelled_orders: int
    returned_orders: int
    cancel_rate_pct: float
    return_rate_pct: float
    defective_returns: int
    non_defective_returns: int
    refund_vnd: int


class OverviewResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start_date: date | None = None
    end_date: date | None = None
    channel: str | None = None
    warehouse_code: str | None = None
    kpis: OverviewKPIs
    previous_kpis: OverviewKPIs | None = None
    deltas: OverviewDeltas | None = None
    daily_series: list[DailyRevenuePoint]
    previous_daily_series: list[DailyRevenuePoint] = Field(default_factory=list)
    channel_breakdown: list[ChannelBreakdownItem]
    branch_breakdown: list[BranchBreakdownItem]
    cohort_series: list[CohortSeriesPoint]
    top_products: list[TopProductItem] = Field(default_factory=list)
    customer_mix: CustomerMixSummary | None = None
    return_reasons_by_channel: list[ChannelReturnBreakdownItem] = Field(default_factory=list)
    rounding_meta: RoundingMeta = Field(default_factory=RoundingMeta)


class SizeStockCell(BaseModel):
    model_config = ConfigDict(extra="forbid")

    size: str
    available: int
    status: str


class BrokenSizeRunItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    spu_code: str | None = None
    product_name: str
    color: str | None = None
    warehouse_code: str
    is_hub: bool = False
    total_sizes: int
    low_or_oos_sizes: int
    total_available: int
    min_size_available: int
    size_breakdown: list[SizeStockCell] = Field(default_factory=list)


class DeadStockItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    variant_id: UUID
    sku: str
    product_name: str
    size: str | None = None
    color: str | None = None
    warehouse_code: str
    available_qty: int
    unit_cost_vnd: int
    tied_capital_vnd: int
    units_sold_30d: int = 0


class DeadStockSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total_dead_skus: int
    total_dead_units: int
    tied_capital_vnd: int
    aging_buckets: dict[str, int] = Field(default_factory=dict)
    next_cursor: str | None = None
    has_more: bool = False
    items: list[DeadStockItem] = Field(default_factory=list)


class TransferOpportunityItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    variant_id: UUID
    sku: str
    product_name: str
    size: str | None = None
    color: str | None = None
    donor_warehouse_code: str
    donor_available: int
    receiver_warehouse_code: str
    receiver_available: int
    suggested_transfer_qty: int


class MerchandisingResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    warehouse_code: str | None = None
    broken_size_runs: list[BrokenSizeRunItem] = Field(default_factory=list)
    dead_stock: DeadStockSummary
    transfer_opportunities: list[TransferOpportunityItem] = Field(default_factory=list)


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


class DeviceBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    device_type: str
    events: int
    sessions: int
    purchases: int
    share_pct: float


class UtmCampaignBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    utm_campaign: str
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


class RopoBranchBreakdownItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    warehouse_code: str
    warehouse_name: str
    bopis_orders: int
    bopis_revenue_vnd: int
    ropo_assisted_orders: int


class RopoSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    bopis_orders: int = 0
    bopis_revenue_vnd: int = 0
    bopis_share_of_web_pct: float = 0.0
    ropo_assisted_orders: int = 0
    ropo_assisted_revenue_vnd: int = 0
    ropo_conversion_rate_pct: float = 0.0
    branch_breakdown: list[RopoBranchBreakdownItem] = Field(default_factory=list)


class FunnelResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start_date: date | None = None
    end_date: date | None = None
    utm_source: str | None = None
    totals: FunnelTotals
    conversion_rates: FunnelConversionRates
    utm_breakdown: list[UtmBreakdownItem]
    device_breakdown: list[DeviceBreakdownItem] = Field(default_factory=list)
    utm_campaign_breakdown: list[UtmCampaignBreakdownItem] = Field(default_factory=list)
    daily_funnel: list[DailyFunnelPoint]
    affiliate_partners: list[AffiliatePartnerItem]
    ropo_summary: RopoSummary | None = None


class WarehouseHealthItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    warehouse_id: UUID
    warehouse_code: str
    warehouse_name: str
    is_hub: bool = False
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


class SampleReviewItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    review_id: UUID
    reviewer_name: str
    rating: int
    created_at: datetime
    order_code: str | None = None
    verified_purchase: bool = False
    comment: str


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
    sample_reviews: list[SampleReviewItem] = Field(default_factory=list)


class VocQcSummaryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    analyzed_reviews: int
    total_reviews: int
    total_qc_rows: int
    flagged_qc_rows: int
    aspect_scorecard: list[AspectScorecardItem]
    qc_alerts: list[QcProductAlertItem]
